// Testes de ponta a ponta com o servidor real, num diretório de dados temporário.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'loja-'));
fs.copyFileSync(path.join(__dirname, '..', 'data', 'products.json'), path.join(tmp, 'products.json'));
process.env.DATA_DIR = tmp;
process.env.ARQUIVO_PIX_DESLIGADO = path.join(tmp, 'PIX-DESLIGADO');
process.env.ARQUIVO_CARTAO_DESLIGADO = path.join(tmp, 'CARTAO-DESLIGADO');
process.env.SYNCPAY_MODE = 'simulado';
process.env.SYNCPAY_WEBHOOK_SECRET = 'segredo-de-teste';
process.env.ADMIN_PASSWORD = 'senha-teste';
process.env.TRUST_PROXY = '1';
process.env.BRINDE_MINIMO = '2'; // os testes cobrem o caso geral leve 2, ganhe 1
process.env.OFERTA_FIM = '2099-12-31T23:59:59-03:00';

const { server, cpfValido } = require('../server');
const { verifySignature } = require('../lib/syncpay');
const store = require('../lib/store');

let base;
before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

const post = (url, body, headers = {}) => fetch(base + url, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body),
});
const cliente = { nome: 'Cliente Teste', email: 'cliente@exemplo.com', cpf: '529.982.247-25', telefone: '(48) 99999-0000' };
const entrega = { endereco: 'Rua Teste, 10', bairro: 'Centro' };

function assinar(corpo, t = Math.floor(Date.now() / 1000), segredo = 'segredo-de-teste') {
  const v1 = crypto.createHmac('sha256', segredo).update(`${t}.${corpo}`).digest('hex');
  return `t=${t},v1=${v1}`;
}

test('CPF: aceita válido e recusa inválido', () => {
  assert.equal(cpfValido('529.982.247-25'), true);
  assert.equal(cpfValido('111.111.111-11'), false);
  assert.equal(cpfValido('529.982.247-24'), false);
});

test('assinatura do webhook: válida, adulterada e expirada', () => {
  const corpo = '{"a":1}';
  assert.equal(verifySignature(corpo, assinar(corpo), 'segredo-de-teste'), true);
  assert.equal(verifySignature('{"a":2}', assinar(corpo), 'segredo-de-teste'), false);
  assert.equal(verifySignature(corpo, assinar(corpo, Math.floor(Date.now() / 1000) - 600), 'segredo-de-teste'), false);
  assert.equal(verifySignature(corpo, assinar(corpo, undefined, 'outro'), 'segredo-de-teste'), false);
});

test('lista todos os produtos à venda', async () => {
  const lista = await (await fetch(`${base}/api/produtos`)).json();
  assert.equal(lista.length, JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'products.json'), 'utf8')).filter((p) => p.ativo !== false).length);
  assert.ok(lista.length > 100);
  assert.ok(lista.every((p) => p.preco > 0 && p.disponivel >= 0 && p.imagem));
});

test('recusa pedido sem confirmação de idade ou com CPF inválido', async () => {
  const id = store.listProducts()[0].id;
  let r = await post('/api/pedidos', { itens: [{ id, qtd: 1 }], cliente, entrega });
  assert.equal(r.status, 422);
  r = await post('/api/pedidos', { itens: [{ id, qtd: 1 }], cliente: { ...cliente, cpf: '123' }, entrega, maior_de_idade: true });
  assert.equal(r.status, 422);
});

test('recusa quantidade acima do estoque', async () => {
  const p = store.listProducts()[0];
  const r = await post('/api/pedidos', { itens: [{ id: p.id, qtd: p.estoque + 1 }], cliente, entrega, maior_de_idade: true });
  assert.equal(r.status, 409);
});

test('fluxo completo: pedido, Pix, webhook pago e baixa de estoque uma única vez', async () => {
  const p = store.listProducts().find((x) => x.estoque >= 3);
  const estoqueAntes = p.estoque;
  const r = await post('/api/pedidos', { itens: [{ id: p.id, qtd: 2 }], cliente, entrega, maior_de_idade: true });
  assert.equal(r.status, 201);
  const pedido = await r.json();
  assert.equal(pedido.status, 'pending');
  assert.equal(pedido.total, Math.round(p.preco * 2 * 100) / 100); // Pix: entrega grátis
  assert.ok(pedido.pix_code && pedido.qr_code.startsWith('data:image/png;base64,'));

  // Enquanto aguarda pagamento, as 2 unidades ficam reservadas.
  const disp = (await (await fetch(`${base}/api/produtos`)).json()).find((x) => x.id === p.id).disponivel;
  assert.equal(disp, estoqueAntes - 2);

  const interno = store.getOrder(pedido.id);
  const evento = JSON.stringify({
    event: 'transaction.updated', event_id: 'evt-1', occurred_at: new Date().toISOString(), api_version: '1',
    transaction: { reference_id: interno.transaction_id, status: 'completed', previous_status: 'pending', amount: pedido.total },
  });

  // Sem assinatura válida: recusado e nada muda.
  let w = await post('/webhook/syncpay', evento, { 'X-SyncPay-Signature': 't=1,v1=abc' });
  assert.equal(w.status, 401);
  assert.equal(store.getOrder(pedido.id).status, 'pending');

  w = await post('/webhook/syncpay', evento, { 'X-SyncPay-Signature': assinar(evento) });
  assert.equal(w.status, 200);
  const pago = await (await fetch(`${base}/api/pedidos/${pedido.id}`)).json();
  assert.equal(pago.status, 'completed');
  assert.equal(pago.pix_code, null);
  assert.equal(store.getProduct(p.id).estoque, estoqueAntes - 2);

  // Aviso repetido (retentativa) não baixa o estoque de novo.
  w = await post('/webhook/syncpay', evento, { 'X-SyncPay-Signature': assinar(evento) });
  assert.equal(w.status, 200);
  assert.equal(store.getProduct(p.id).estoque, estoqueAntes - 2);

  // Os arquivos de dados foram gravados.
  const salvo = JSON.parse(fs.readFileSync(path.join(tmp, 'orders.json'), 'utf8'));
  assert.equal(salvo.find((o) => o.id === pedido.id).status, 'completed');
});

test('webhook de transação desconhecida (teste da SyncPay) responde 200', async () => {
  const corpo = JSON.stringify({ event: 'transaction.updated', event_id: 'evt-x', transaction: { reference_id: 'nao-existe', status: 'completed' } });
  const w = await post('/webhook/syncpay', corpo, { 'X-SyncPay-Signature': assinar(corpo) });
  assert.equal(w.status, 200);
});

test('painel exige senha e altera estoque', async () => {
  let r = await fetch(`${base}/api/admin/dados`);
  assert.equal(r.status, 401);
  const auth = { Authorization: `Basic ${Buffer.from('admin:senha-teste').toString('base64')}` };
  r = await fetch(`${base}/api/admin/dados`, { headers: auth });
  assert.equal(r.status, 200);
  const id = store.listProducts()[1].id;
  r = await post(`/api/admin/produtos/${id}`, { estoque: 42 }, auth);
  assert.equal(r.status, 200);
  assert.equal(store.getProduct(id).estoque, 42);
});

test('não serve arquivos fora da pasta pública nem o painel sem senha', async () => {
  assert.equal((await fetch(`${base}/..%2Fserver.js`)).status, 404);
  assert.equal((await fetch(`${base}/admin.html`)).status, 404);
  assert.equal((await fetch(`${base}/admin`)).status, 401);
});

test('cartão na entrega: sem CPF, taxa de R$ 10, estoque baixa na hora e volta se cancelar', async () => {
  const p = store.listProducts().find((x) => x.estoque >= 2 && x.id !== store.listProducts()[1].id);
  const antes = p.estoque;
  const r = await post('/api/pedidos', {
    pagamento: 'cartao', itens: [{ id: p.id, qtd: 1 }], maior_de_idade: true,
    cliente: { nome: 'Cliente Cartão', telefone: '+55 (48) 98888-7777' }, entrega,
  });
  assert.equal(r.status, 201);
  const pedido = await r.json();
  assert.equal(pedido.pagamento, 'cartao');
  assert.equal(pedido.status, 'na_entrega');
  assert.equal(pedido.pix_code, null);
  assert.equal(pedido.total, Math.round((p.preco + 10) * 100) / 100);
  assert.equal(store.getProduct(p.id).estoque, antes - 1);
  assert.equal(store.getOrder(pedido.id).cliente.telefone, '48988887777');

  const auth = { Authorization: `Basic ${Buffer.from('admin:senha-teste').toString('base64')}` };
  let c = await post(`/api/admin/pedidos/${pedido.id}/entrega`, { status_entrega: 'cancelado' }, auth);
  assert.equal(c.status, 200);
  assert.equal(store.getProduct(p.id).estoque, antes);
  c = await post(`/api/admin/pedidos/${pedido.id}/entrega`, { status_entrega: 'cancelado' }, auth);
  assert.equal(store.getProduct(p.id).estoque, antes); // repetir o cancelamento não devolve de novo
  c = await post(`/api/admin/pedidos/${pedido.id}/entrega`, { status_entrega: 'novo' }, auth);
  assert.equal(store.getProduct(p.id).estoque, antes - 1);
});

test('Pix continua exigindo CPF', async () => {
  const id = store.listProducts()[0].id;
  const r = await post('/api/pedidos', { pagamento: 'pix', itens: [{ id, qtd: 1 }], cliente: { nome: 'Sem CPF', telefone: '48999990000' }, entrega, maior_de_idade: true });
  assert.equal(r.status, 422);
});

test('leve 2, ganhe 1: brinde sai de graça, baixa o estoque e precisa ser um produto do carrinho', async () => {
  const ps = store.listProducts().filter((x) => x.estoque >= 3).slice(-2);
  const [a, b] = ps;
  const antesA = a.estoque;
  const ip = { 'X-Forwarded-For': '10.9.9.9' };
  const base = { pagamento: 'cartao', maior_de_idade: true, cliente: { nome: 'Cliente Brinde', telefone: '48977776666' }, entrega };
  let r = await post('/api/pedidos', { ...base, itens: [{ id: a.id, qtd: 1 }, { id: b.id, qtd: 1 }], brinde: a.id }, ip);
  assert.equal(r.status, 201);
  const pedido = await r.json();
  const brinde = pedido.itens.find((i) => i.brinde);
  assert.equal(brinde.id, a.id);
  assert.equal(brinde.preco, 0);
  assert.equal(pedido.total, Math.round((a.preco + b.preco + 10) * 100) / 100);
  assert.equal(store.getProduct(a.id).estoque, antesA - 2);

  // Com 1 produto só não tem brinde; brinde de produto fora do carrinho é recusado.
  r = await post('/api/pedidos', { ...base, itens: [{ id: b.id, qtd: 1 }], brinde: b.id }, ip);
  assert.equal((await r.json()).itens.some((i) => i.brinde), false);
  const outro = store.listProducts().find((x) => x.id !== a.id && x.id !== b.id && x.estoque > 0);
  r = await post('/api/pedidos', { ...base, itens: [{ id: b.id, qtd: 2 }], brinde: outro.id }, ip);
  assert.equal(r.status, 409);
});

test('oferta mostra a data real de fim no /api/config', async () => {
  const c = await (await fetch(`${base}/api/config`)).json();
  assert.equal(c.oferta_fim, '2099-12-31T23:59:59-03:00');
  assert.equal(c.brinde_minimo, 2);
  assert.ok(c.aviso);
});

test('Pix desligado: some do /api/config e pedido no Pix é recusado', async () => {
  const arq = process.env.ARQUIVO_PIX_DESLIGADO;
  fs.writeFileSync(arq, '');
  try {
    const cfg = await (await fetch(`${base}/api/config`)).json();
    assert.equal(cfg.pix, false);
    const p = store.listProducts().find((x) => x.estoque >= 1);
    const r = await post('/api/pedidos', { pagamento: 'pix', itens: [{ id: p.id, qtd: 1 }], maior_de_idade: true, cliente, entrega }, { 'X-Forwarded-For': '10.7.7.7' });
    assert.equal(r.status, 409);
  } finally { fs.rmSync(arq, { force: true }); }
});

test('Cartão desligado: some do /api/config e pedido no cartão é recusado', async () => {
  const arq = process.env.ARQUIVO_CARTAO_DESLIGADO;
  fs.writeFileSync(arq, '');
  try {
    const cfg = await (await fetch(`${base}/api/config`)).json();
    assert.equal(cfg.cartao, false);
    const p = store.listProducts().find((x) => x.estoque >= 1);
    const r = await post('/api/pedidos', { pagamento: 'cartao', itens: [{ id: p.id, qtd: 1 }], maior_de_idade: true, cliente, entrega }, { 'X-Forwarded-For': '10.6.6.6' });
    assert.equal(r.status, 409);
  } finally { fs.rmSync(arq, { force: true }); }
});

test('ajuste de 20%: termina em ,90 e roda uma vez só', async () => {
  const { terminaEm90, aplicarPendentes } = require('../lib/ajustes');
  assert.equal(terminaEm90(129.9 * 0.8), 103.9);
  assert.equal(terminaEm90(349.9 * 0.8), 279.9);
  const p = store.listProducts().find((x) => x.preco_de > 0);
  await store.mutate(() => { p.preco = 1; });
  await aplicarPendentes();
  assert.equal(p.preco, terminaEm90(p.preco_de * 0.8));
  await store.mutate(() => { p.preco = 7.9; }); // mudança feita depois, no painel
  await aplicarPendentes();
  assert.equal(p.preco, 7.9);
});
