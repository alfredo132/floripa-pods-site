// Testes da integração FlevoPay com uma imitação da API dela (nada sai para a internet).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'loja-flevo-'));
fs.copyFileSync(path.join(__dirname, '..', 'data', 'products.json'), path.join(tmp, 'products.json'));

// Imitação da FlevoPay: guarda as cobranças e deixa o teste mudar o status delas.
const cobrancas = new Map(); // reference -> { status, amount }
let ultimaCriacao = null;
const falsa = http.createServer((req, res) => {
  const responde = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
  if (req.headers['x-api-key'] !== 'chave-de-teste') return responde(401, { error: 'unauthorized' });
  const u = new URL(req.url, 'http://x');
  if (req.method === 'POST' && u.pathname === '/api/v1/transaction') {
    let corpo = '';
    req.on('data', (c) => { corpo += c; });
    req.on('end', () => {
      const b = JSON.parse(corpo);
      ultimaCriacao = b;
      cobrancas.set(b.reference, { status: 'pending', amount: b.amount });
      responde(200, { status: 'success', transaction_id: 238, id: b.reference, qr_code: '00020126FLEVO6304ABCD', amount: b.amount });
    });
    return;
  }
  if (req.method === 'GET' && u.pathname === '/api/v1/query' && u.searchParams.get('action') === 'list_transactions') {
    const ref = u.searchParams.get('external_id');
    const c = cobrancas.get(ref);
    return responde(200, c ? [{ id: 238, external_id: ref, status: c.status, amount: c.amount }] : []);
  }
  if (req.method === 'GET' && u.pathname === '/api/v1/seller') return responde(200, { name: 'Loja Teste' });
  return responde(404, { error: 'not found' });
});

let base, server, store;
before(async () => {
  await new Promise((r) => falsa.listen(0, '127.0.0.1', r));
  Object.assign(process.env, {
    DATA_DIR: tmp,
    ARQUIVO_PIX_DESLIGADO: path.join(tmp, 'PIX-DESLIGADO'),
    ARQUIVO_CARTAO_DESLIGADO: path.join(tmp, 'CARTAO-DESLIGADO'),
    PAGAMENTO_GATEWAY: 'flevopay',
    FLEVOPAY_MODE: 'producao',
    FLEVOPAY_API_KEY: 'chave-de-teste',
    FLEVOPAY_BASE_URL: `http://127.0.0.1:${falsa.address().port}`,
    FLEVOPAY_WEBHOOK_TOKEN: 'token-secreto-de-teste',
    LOJA_URL: 'https://loja.exemplo',
    ADMIN_PASSWORD: 'senha-teste',
  });
  ({ server } = require('../server'));
  store = require('../lib/store');
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); falsa.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

const post = (url, body) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const pedidoPix = (id, qtd = 1) => post('/api/pedidos', {
  pagamento: 'pix', itens: [{ id, qtd }], maior_de_idade: true,
  cliente: { nome: 'Cliente Flevo', email: 'cliente@exemplo.com', cpf: '529.982.247-25', telefone: '(48) 99999-0000' },
  entrega: { endereco: 'Rua Teste, 10', bairro: 'Centro' },
});

test('gera o Pix na FlevoPay em centavos, com a referência do pedido e a URL do webhook', async () => {
  const p = store.listProducts().find((x) => x.estoque >= 2);
  const r = await pedidoPix(p.id);
  assert.equal(r.status, 201);
  const pedido = await r.json();
  assert.equal(pedido.pix_code, '00020126FLEVO6304ABCD');
  assert.equal(ultimaCriacao.amount, Math.round(pedido.total * 100));
  assert.equal(ultimaCriacao.reference, pedido.id);
  assert.equal(ultimaCriacao.source, 'api_externa');
  assert.equal(ultimaCriacao.customer.document, '52998224725');
  assert.equal(ultimaCriacao.postback_url, 'https://loja.exemplo/webhook/flevopay?token=token-secreto-de-teste');
  const cfg = await (await fetch(`${base}/api/config`)).json();
  assert.equal(cfg.gateway, 'FlevoPay');
  assert.equal(cfg.simulado, false);
});

test('webhook: token errado é recusado e corpo falso não marca como pago', async () => {
  const p = store.listProducts().find((x) => x.estoque >= 2);
  const pedido = await (await pedidoPix(p.id)).json();
  let r = await post('/webhook/flevopay?token=errado', { external_id: pedido.id, status: 'approved' });
  assert.equal(r.status, 401);
  // Token certo, mas a FlevoPay ainda diz "pending": o corpo dizendo "approved" não vale.
  r = await post('/webhook/flevopay?token=token-secreto-de-teste', { external_id: pedido.id, status: 'approved' });
  assert.equal(r.status, 200);
  assert.equal(store.getOrder(pedido.id).status, 'pending');
});

test('webhook: pagamento confirmado na API marca como pago e baixa o estoque uma vez', async () => {
  const p = store.listProducts().find((x) => x.estoque >= 2);
  const antes = store.getProduct(p.id).estoque;
  const pedido = await (await pedidoPix(p.id)).json();
  cobrancas.get(pedido.id).status = 'approved';
  const aviso = { external_id: pedido.id, status: 'approved' };
  assert.equal((await post('/webhook/flevopay?token=token-secreto-de-teste', aviso)).status, 200);
  assert.equal((await post('/webhook/flevopay?token=token-secreto-de-teste', aviso)).status, 200); // repetido
  assert.equal(store.getOrder(pedido.id).status, 'completed');
  assert.equal(store.getProduct(p.id).estoque, antes - 1);
});

test('webhook: valor pago diferente do pedido não confirma e deixa alerta', async () => {
  const p = store.listProducts().find((x) => x.estoque >= 2);
  const pedido = await (await pedidoPix(p.id)).json();
  Object.assign(cobrancas.get(pedido.id), { status: 'approved', amount: 100 });
  await post('/webhook/flevopay?token=token-secreto-de-teste', { external_id: pedido.id });
  const o = store.getOrder(pedido.id);
  assert.equal(o.status, 'pending');
  assert.match(o.alerta, /Valor pago/);
});
