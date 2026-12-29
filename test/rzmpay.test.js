// Testes da integração RzmPay com uma imitação da API dela (nada sai para a internet).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'loja-rzm-'));
fs.copyFileSync(path.join(__dirname, '..', 'data', 'products.json'), path.join(tmp, 'products.json'));
const TOKEN = 'nxp_token_de_teste';

const cobrancas = new Map(); // uuid -> { status, amount }
let ultimaCriacao = null;
const falsa = http.createServer((req, res) => {
  const responde = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
  if (req.headers.authorization !== `Bearer ${TOKEN}`) return responde(401, { success: false, message: 'unauthorized' });
  if (req.method === 'POST' && req.url === '/api/v1/payments/pix') {
    let corpo = '';
    req.on('data', (c) => { corpo += c; });
    req.on('end', () => {
      const b = JSON.parse(corpo);
      ultimaCriacao = b;
      const uuid = crypto.randomUUID();
      cobrancas.set(uuid, { status: 'pending', amount: b.amount });
      responde(201, { success: true, data: { transaction_uuid: uuid, amount: b.amount, status: 'pending', pix_code: '00020101RZM6304ABCD' } });
    });
    return;
  }
  const m = req.url.match(/^\/api\/v1\/payments\/([\w-]+)$/);
  if (req.method === 'GET' && m) {
    const c = cobrancas.get(m[1]);
    return c ? responde(200, { success: true, data: { uuid: m[1], ...c } }) : responde(404, { success: false });
  }
  if (req.method === 'GET' && req.url === '/api/v1/balance') return responde(200, { success: true, data: { balance: 0, available: 0, frozen: 0 } });
  return responde(404, { success: false });
});

let base, server, store;
before(async () => {
  await new Promise((r) => falsa.listen(0, '127.0.0.1', r));
  Object.assign(process.env, {
    DATA_DIR: tmp,
    ARQUIVO_PIX_DESLIGADO: path.join(tmp, 'PIX-DESLIGADO'),
    ARQUIVO_CARTAO_DESLIGADO: path.join(tmp, 'CARTAO-DESLIGADO'),
    PAGAMENTO_GATEWAY: 'rzmpay',
    RZMPAY_MODE: 'producao',
    RZMPAY_TOKEN: TOKEN,
    RZMPAY_CLIENT_ID: 'cliente-teste',
    RZMPAY_BASE_URL: `http://127.0.0.1:${falsa.address().port}/api/v1`,
    ADMIN_PASSWORD: 'senha-teste',
    TRUST_PROXY: '1',
  });
  ({ server } = require('../server'));
  store = require('../lib/store');
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); falsa.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

let ip = 1;
const pedidoPix = (itens) => fetch(`${base}/api/pedidos`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.5.5.${ip++}` },
  body: JSON.stringify({
    pagamento: 'pix', itens, maior_de_idade: true,
    cliente: { nome: 'Cliente Rzm', email: 'cliente@exemplo.com', cpf: '529.982.247-25', telefone: '(48) 99999-0000' },
    entrega: { endereco: 'Rua Teste, 10', bairro: 'Centro' },
  }),
});
const assinar = (corpo, chave = TOKEN) => crypto.createHmac('sha256', chave).update(corpo).digest('hex');
const aviso = (obj, assinatura) => {
  const corpo = JSON.stringify(obj);
  return fetch(`${base}/webhook/rzmpay`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Webhook-Signature': assinatura ?? assinar(corpo) }, body: corpo });
};
const barato = () => store.listProducts().find((x) => x.estoque >= 3 && x.preco < 100);

test('gera o Pix na RzmPay em reais, com CPF e e-mail do cliente', async () => {
  const r = await pedidoPix([{ id: barato().id, qtd: 1 }]);
  assert.equal(r.status, 201);
  const pedido = await r.json();
  assert.equal(pedido.pix_code, '00020101RZM6304ABCD');
  assert.equal(ultimaCriacao.amount, pedido.total);
  assert.equal(ultimaCriacao.payer_cpf, '52998224725');
  assert.equal(ultimaCriacao.payer_email, 'cliente@exemplo.com');
  const cfg = await (await fetch(`${base}/api/config`)).json();
  assert.equal(cfg.gateway, 'RzmPay');
  assert.equal(cfg.pix_maximo, 300);
});

test('recusa Pix acima de R$ 300 com mensagem clara', async () => {
  const p = store.listProducts().find((x) => x.estoque >= 4 && x.preco >= 80);
  const r = await pedidoPix([{ id: p.id, qtd: Math.ceil(301 / p.preco) }]);
  assert.equal(r.status, 409);
  assert.match((await r.json()).erro, /até R\$ 300,00/);
});

test('webhook: assinatura errada é recusada; certa marca como pago e baixa o estoque uma vez', async () => {
  const p = barato();
  const antes = store.getProduct(p.id).estoque;
  const pedido = await (await pedidoPix([{ id: p.id, qtd: 1 }])).json();
  const o = store.getOrder(pedido.id);
  const evento = { event: 'transaction.completed', data: { transaction_id: o.transaction_id, amount_gross: o.total.toFixed(2), status: 'completed' } };
  assert.equal((await aviso(evento, assinar('outro corpo'))).status, 401);
  assert.equal((await aviso(evento, assinar(JSON.stringify(evento), 'nxp_outro'))).status, 401);
  assert.equal(store.getOrder(pedido.id).status, 'pending');
  assert.equal((await aviso(evento)).status, 200);
  assert.equal((await aviso(evento)).status, 200); // repetido
  assert.equal(store.getOrder(pedido.id).status, 'completed');
  assert.equal(store.getProduct(p.id).estoque, antes - 1);
});

test('webhook: valor diferente não confirma; vencido marca como falhou', async () => {
  const p = barato();
  const a = await (await pedidoPix([{ id: p.id, qtd: 1 }])).json();
  const oa = store.getOrder(a.id);
  await aviso({ event: 'transaction.completed', data: { transaction_id: oa.transaction_id, amount_gross: '1.00', status: 'completed' } });
  assert.equal(store.getOrder(a.id).status, 'pending');
  assert.match(store.getOrder(a.id).alerta, /Valor pago/);
  const b = await (await pedidoPix([{ id: p.id, qtd: 1 }])).json();
  const ob = store.getOrder(b.id);
  await aviso({ event: 'transaction.failed', data: { transaction_id: ob.transaction_id, amount_gross: ob.total.toFixed(2), status: 'expired' } });
  assert.equal(store.getOrder(b.id).status, 'failed');
});
