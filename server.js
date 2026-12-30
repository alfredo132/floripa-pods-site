// Servidor da loja Floripa Pods: catálogo, carrinho, checkout Pix (SyncPay ou FlevoPay) e painel.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const QRCode = require('qrcode');
const store = require('./lib/store');
const syncpay = require('./lib/syncpay');
const flevopay = require('./lib/flevopay');
const rzmpay = require('./lib/rzmpay');
const gateway = require('./lib/pagamento');
const { isTechAudience } = require('./lib/cloaking');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC_DIR = path.join(__dirname, 'public');
// Pix: entrega grátis. Cartão (pago na entrega, na maquininha): taxa fixa.
const TAXA_ENTREGA = Number(process.env.TAXA_PIX || 0); // TAXA_ENTREGA antiga (R$ 10) não vale mais
const TAXA_CARTAO = Number(process.env.TAXA_CARTAO || 10);
// Oferta "compre 1, leve outro de graça": com esta quantidade ou mais no carrinho, o cliente ganha 1 unidade
// grátis de um dos produtos que comprou (1 brinde por pedido). 0 desliga a oferta.
const BRINDE_MINIMO = Number(process.env.BRINDE_MINIMO || 1); // vazio = 1; "0" desliga
// Fim real da oferta (horário de Brasília). Depois disso a faixa e o brinde saem do site sozinhos.
const OFERTA_FIM = process.env.OFERTA_FIM || '2026-12-31T23:59:59-03:00';
const ofertaAtiva = () => !(Date.now() > Date.parse(OFERTA_FIM));
const brindeMinimo = () => (ofertaAtiva() ? BRINDE_MINIMO : 0);
const RESERVA_MINUTOS = Number(process.env.RESERVA_MINUTOS || 30);
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const WEBHOOK_SECRET = process.env.SYNCPAY_WEBHOOK_SECRET || '';
const FLEVOPAY_WEBHOOK_TOKEN = process.env.FLEVOPAY_WEBHOOK_TOKEN || '';

const CONFIG_PUBLICA = {
  loja: process.env.LOJA_NOME || 'Floripa Pods',
  taxa_entrega: TAXA_ENTREGA,
  taxa_cartao: TAXA_CARTAO,
  // Faixa no topo do site (vazio em LOJA_OFERTA esconde a faixa).
  aviso_titulo: process.env.LOJA_OFERTA_TITULO || 'OFERTA DE ANO NOVO',
  // Nome que aparece como recebedor no app do banco ao pagar o Pix (vazio = texto genérico da SyncPay).
  pix_recebedor: process.env.LOJA_PIX_RECEBEDOR || '',
  gateway: gateway.rotulo,
  pix_maximo: gateway.valorMaximo,
  aviso: process.env.LOJA_OFERTA ?? 'Compre 1 e leve outro de GRAÇA! Em qualquer produto, você ganha mais 1 igual de brinde.',
  oferta_fim: OFERTA_FIM,
  simulado: gateway.isSimulated(),
};

// Pix desligado: se existir o arquivo PIX-DESLIGADO na pasta do projeto, o site só aceita cartão na entrega.
const ARQUIVO_PIX_DESLIGADO = process.env.ARQUIVO_PIX_DESLIGADO || path.join(__dirname, 'PIX-DESLIGADO');
const pixLigado = () => !fs.existsSync(ARQUIVO_PIX_DESLIGADO);
// Cartão desligado: se existir o arquivo CARTAO-DESLIGADO, o site não aceita cartão na entrega.
const ARQUIVO_CARTAO_DESLIGADO = process.env.ARQUIVO_CARTAO_DESLIGADO || path.join(__dirname, 'CARTAO-DESLIGADO');
const cartaoLigado = () => !fs.existsSync(ARQUIVO_CARTAO_DESLIGADO);
function configPublica() {
  const ativa = ofertaAtiva();
  return { ...CONFIG_PUBLICA, aviso: ativa ? CONFIG_PUBLICA.aviso : '', brinde_minimo: brindeMinimo(), pix: pixLigado(), cartao: cartaoLigado() };
}

const STATUS_PAGAMENTO = {
  pending: 'Aguardando pagamento',
  completed: 'Pago',
  failed: 'Não pago',
  refused: 'Recusado',
  three_ds_failed: 'Recusado',
  refunding: 'Estorno em andamento',
  refunded: 'Estornado',
  chargeback: 'Contestado',
  med: 'Contestação (MED)',
  na_entrega: 'Cartão: cobrar na entrega',
};

// ---------- utilidades ----------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
};
const SITE_URL = (process.env.LOJA_URL || 'https://floripapodss.com').replace(/\/+$/, '');
const escHtml = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline' https://www.googletagmanager.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self' https://www.google-analytics.com https://*.googletagmanager.com; font-src 'self' data: https:; frame-src https://www.google.com; base-uri 'self'; form-action 'self'",
    ...headers,
  });
  res.end(body);
}
const json = (res, status, data) => send(res, status, JSON.stringify(data), {
  'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
});

function readBody(req, limit = 100 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('Corpo muito grande'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
async function readJsonBody(req) {
  const raw = await readBody(req);
  try { return JSON.parse(raw || '{}'); } catch { throw Object.assign(new Error('JSON inválido'), { status: 400 }); }
}

const round2 = (n) => Math.round(n * 100) / 100;
const onlyDigits = (s) => String(s || '').replace(/\D/g, '');

function cpfValido(cpf) {
  const d = onlyDigits(cpf);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  for (const len of [9, 10]) {
    let soma = 0;
    for (let i = 0; i < len; i++) soma += Number(d[i]) * (len + 1 - i);
    const dig = ((soma * 10) % 11) % 10;
    if (dig !== Number(d[len])) return false;
  }
  return true;
}

// Limite simples por IP para o checkout (evita gerar cobranças em massa).
const tentativas = new Map();
function limiteExcedido(ip, max = 8, janelaMs = 10 * 60 * 1000) {
  const agora = Date.now();
  const lista = (tentativas.get(ip) || []).filter((t) => agora - t < janelaMs);
  lista.push(agora);
  tentativas.set(ip, lista);
  return lista.length > max;
}
const clientIp = (req) => (process.env.TRUST_PROXY === '1' && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim())
  || req.socket.remoteAddress || '';

// Trava de tentativas do /admin: 10 falhas em 10 min bloqueiam o IP.
const tentativasAdmin = new Map();
function adminBloqueado(ip) {
  const agora = Date.now();
  const lista = (tentativasAdmin.get(ip) || []).filter((t) => agora - t < 10 * 60 * 1000);
  tentativasAdmin.set(ip, lista);
  return lista.length >= 10;
}
function registrarFalhaAdmin(ip) {
  const agora = Date.now();
  const lista = (tentativasAdmin.get(ip) || []).filter((t) => agora - t < 10 * 60 * 1000);
  lista.push(agora);
  tentativasAdmin.set(ip, lista);
}

// Quantidade "segurada" por pedidos aguardando pagamento recentes.
function reservado(productId, exceptOrderId) {
  const limite = Date.now() - RESERVA_MINUTOS * 60 * 1000;
  let total = 0;
  for (const o of store.listOrders()) {
    if (o.id === exceptOrderId || !['pending', 'criando'].includes(o.status) || Date.parse(o.created_at) < limite) continue;
    for (const it of o.itens) if (it.id === productId) total += it.qtd;
  }
  return total;
}
const disponivel = (p) => Math.max(0, p.estoque - reservado(p.id));

function produtoPublico(p) {
  return {
    id: p.id, nome: p.nome, marca: p.marca, preco: p.preco, preco_de: p.preco_de,
    imagem: p.imagem, descricao: p.descricao, disponivel: disponivel(p),
  };
}

async function pedidoPublico(o) {
  return {
    id: o.id,
    status: o.status,
    status_texto: STATUS_PAGAMENTO[o.status] || o.status,
    status_entrega: o.status_entrega,
    itens: o.itens,
    subtotal: o.subtotal,
    taxa_entrega: o.taxa_entrega,
    pagamento: o.pagamento || 'pix',
    total: o.total,
    pix_code: o.status === 'pending' ? o.pix_code : null,
    qr_code: o.status === 'pending' && o.pix_code ? await QRCode.toDataURL(o.pix_code, { margin: 1, width: 320 }) : null,
    created_at: o.created_at,
    paid_at: o.paid_at || null,
  };
}

// Aplica um novo status de pagamento. O estoque só baixa uma vez, quando o pedido é pago.
function aplicarStatus(order, status, origem) {
  if (!STATUS_PAGAMENTO[status]) return;
  order.historico.push({ em: new Date().toISOString(), status, origem });
  order.status = status;
  if (status === 'completed' && !order.estoque_baixado) {
    order.estoque_baixado = true;
    order.paid_at = new Date().toISOString();
    for (const it of order.itens) {
      const p = store._products().find((x) => x.id === it.id);
      if (!p) continue;
      p.estoque -= it.qtd;
      if (p.estoque < 0) { order.alerta = 'Estoque ficou negativo: confira antes de entregar.'; p.estoque = 0; }
    }
  }
}

// ---------- rotas da loja ----------
async function criarPedido(req, res) {
  if (limiteExcedido(clientIp(req))) return json(res, 429, { erro: 'Muitas tentativas. Aguarde alguns minutos.' });
  const body = await readJsonBody(req);
  const c = body.cliente || {};
  const e = body.entrega || {};
  const erros = [];
  const pagamento = body.pagamento === 'cartao' ? 'cartao' : 'pix';
  if (pagamento === 'cartao' && !cartaoLigado()) return json(res, 409, { erro: 'O pagamento com cartão não está disponível no momento.' });
  if (pagamento === 'pix' && !pixLigado()) return json(res, 409, { erro: 'O Pix está temporariamente indisponível. Escolha cartão na entrega.' });
  if (!body.maior_de_idade) erros.push('Confirme que você tem 18 anos ou mais.');
  if (!String(c.nome || '').trim() || String(c.nome).trim().length < 3) erros.push('Informe seu nome completo.');
  let tel = onlyDigits(c.telefone);
  if (tel.length > 11 && tel.startsWith('55')) tel = tel.slice(2);
  if (tel.length < 10 || tel.length > 11) erros.push('Informe um telefone com DDD.');
  const endereco = String(e.endereco || [e.rua, e.numero].filter(Boolean).join(', ')).trim();
  if (endereco.length < 5) erros.push('Informe o endereço (rua e número).');
  if (!String(e.bairro || '').trim()) erros.push('Informe o bairro.');
  // A SyncPay pede CPF e e-mail para gerar o Pix.
  if (pagamento === 'pix') {
    if (!cpfValido(c.cpf)) erros.push('Informe um CPF válido (a SyncPay pede para gerar o Pix).');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(c.email || ''))) erros.push('Informe um e-mail válido.');
  }
  const itensReq = Array.isArray(body.itens) ? body.itens : [];
  if (!itensReq.length) erros.push('Seu carrinho está vazio.');
  if (erros.length) return json(res, 422, { erro: erros[0], erros });

  // Monta e confere os itens dentro da fila, para o estoque não ser disputado.
  const resultado = await store.mutate(() => {
    const itens = [];
    for (const raw of itensReq) {
      const p = store._products().find((x) => x.id === raw.id && x.ativo !== false);
      const qtd = Math.floor(Number(raw.qtd));
      if (!p || !(qtd > 0) || qtd > 50) return { erro: 'Produto inválido no carrinho.' };
      if (qtd > disponivel(p)) return { erro: `Só temos ${disponivel(p)} unidade(s) de ${p.nome}.` };
      const existente = itens.find((i) => i.id === p.id);
      if (existente) { existente.qtd += qtd; continue; }
      itens.push({ id: p.id, nome: p.nome, preco: p.preco, qtd });
    }
    const totalQtd = itens.reduce((s, i) => s + i.qtd, 0);
    if (body.brinde && brindeMinimo() > 0 && totalQtd >= brindeMinimo()) {
      const base = itens.find((i) => i.id === body.brinde);
      const p = base && store._products().find((x) => x.id === base.id);
      if (!p) return { erro: 'O brinde precisa ser um dos produtos do seu carrinho.' };
      if (disponivel(p) < base.qtd + 1) return { erro: `Não temos mais unidades de ${p.nome} para o brinde. Escolha outro brinde.` };
      itens.push({ id: p.id, nome: `${p.nome} (BRINDE)`, preco: 0, qtd: 1, brinde: true });
    }
    const subtotal = round2(itens.reduce((s, i) => s + i.preco * i.qtd, 0));
    const taxa = pagamento === 'cartao' ? TAXA_CARTAO : TAXA_ENTREGA;
    if (pagamento === 'pix' && gateway.valorMaximo && subtotal + taxa > gateway.valorMaximo) {
      return { erro: `O Pix aceita pedidos de até R$ ${gateway.valorMaximo.toFixed(2).replace('.', ',')}. Tire algum item do carrinho ou divida em dois pedidos.` };
    }
    const order = {
      id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
      status: 'criando',
      status_entrega: 'novo',
      itens,
      subtotal,
      pagamento,
      taxa_entrega: taxa,
      total: round2(subtotal + taxa),
      cliente: { nome: String(c.nome).trim(), email: String(c.email || '').trim(), cpf: onlyDigits(c.cpf), telefone: tel },
      entrega: {
        endereco: endereco.slice(0, 300), complemento: String(e.complemento || '').trim().slice(0, 120),
        bairro: String(e.bairro).trim().slice(0, 80), cidade: 'Florianópolis', referencia: String(e.referencia || '').trim().slice(0, 200),
      },
      observacao: String(body.observacao || '').slice(0, 500),
      historico: [],
      consultas: 0,
    };
    if (pagamento === 'cartao') {
      // Cartão é cobrado na entrega: o pedido já entra confirmado e o estoque baixa agora.
      order.status = 'na_entrega';
      order.historico.push({ em: order.created_at, status: 'na_entrega', origem: 'criacao' });
      order.estoque_baixado = true;
      for (const it of itens) {
        const p = store._products().find((x) => x.id === it.id);
        if (p) p.estoque = Math.max(0, p.estoque - it.qtd);
      }
    }
    store._orders().push(order);
    return { order };
  });
  if (resultado.erro) return json(res, 409, { erro: resultado.erro });
  const order = resultado.order;
  if (pagamento === 'cartao') return json(res, 201, await pedidoPublico(order));

  let cobranca;
  try {
    cobranca = await gateway.createPixCharge({
      amount: order.total,
      reference: order.id,
      postbackUrl: gateway.nome === 'flevopay' && FLEVOPAY_WEBHOOK_TOKEN
        ? `${SITE_URL}/webhook/flevopay?token=${encodeURIComponent(FLEVOPAY_WEBHOOK_TOKEN)}` : undefined,
      description: `Pedido ${order.id.slice(0, 8)} - ${CONFIG_PUBLICA.loja}`,
      client: { name: order.cliente.nome, email: order.cliente.email, document: order.cliente.cpf, phone: order.cliente.telefone },
    });
  } catch (err) {
    console.error('Erro ao criar cobrança:', err.message, JSON.stringify(err.data || {}));
    await store.mutate(() => { const o = store.getOrder(order.id); o.status = 'erro'; o.erro = err.message; });
    return json(res, 502, { erro: 'Não foi possível gerar o Pix agora. Tente novamente em instantes.' });
  }
  await store.mutate(() => {
    const o = store.getOrder(order.id);
    o.transaction_id = cobranca.identifier;
    o.pix_code = cobranca.pix_code;
    o.status = 'pending';
    o.historico.push({ em: new Date().toISOString(), status: 'pending', origem: 'criacao' });
  });
  return json(res, 201, await pedidoPublico(store.getOrder(order.id)));
}

async function verPedido(req, res, id) {
  const order = store.getOrder(id);
  if (!order) return json(res, 404, { erro: 'Pedido não encontrado.' });
  // Contingência: se o webhook atrasar, consulta o gateway de vez em quando.
  // SyncPay: no máximo 4 consultas (regra deles). FlevoPay: a cada 30 s, até 40 vezes.
  const flevo = gateway.nome === 'flevopay';
  const idade = Date.now() - Date.parse(order.created_at);
  const ultima = order.ultima_consulta ? Date.now() - Date.parse(order.ultima_consulta) : Infinity;
  if (order.status === 'pending' && order.transaction_id && !gateway.isSimulated()
      && idade > (flevo ? 30 : 180) * 1000 && ultima > (flevo ? 30 : 180) * 1000 && order.consultas < (flevo ? 40 : 4)) {
    await store.mutate(() => { order.consultas += 1; order.ultima_consulta = new Date().toISOString(); });
    try {
      const t = await gateway.consultar(order);
      if (t && t.status && t.status !== order.status) await store.mutate(() => aplicarStatus(order, t.status, 'consulta'));
    } catch (err) {
      console.error('Consulta de status falhou:', err.message);
    }
  }
  return json(res, 200, await pedidoPublico(order));
}

// Webhook da FlevoPay. Ela não assina o aviso, então: 1) a URL tem um token secreto;
// 2) o corpo só diz QUAL pedido mudou; o status vem sempre de uma consulta à API da FlevoPay.
async function webhookFlevopay(req, res, url) {
  if (!flevopay.tokenValido(url.searchParams.get('token'), FLEVOPAY_WEBHOOK_TOKEN)) {
    console.warn('Webhook FlevoPay com token inválido recusado');
    return json(res, 401, { erro: 'token inválido' });
  }
  const raw = await readBody(req, 512 * 1024);
  let evento;
  try { evento = JSON.parse(raw); } catch { return json(res, 400, { erro: 'JSON inválido' }); }
  const ref = String(evento.external_id || evento.store_reference || '');
  const order = ref ? store.getOrder(ref) : null;
  if (!order || order.pagamento === 'cartao') return json(res, 200, { ok: true }); // teste, saque ou venda de outro canal
  let t;
  try { t = await flevopay.getTransaction(order.id); } catch (err) {
    console.error('Webhook FlevoPay: consulta falhou:', err.message);
    return json(res, 502, { erro: 'consulta falhou' }); // a FlevoPay tenta de novo
  }
  if (!t || !t.status) return json(res, 200, { ok: true });
  if (t.status === 'completed' && t.amount_cents !== Math.round(order.total * 100)) {
    console.error(`Webhook FlevoPay: valor diferente no pedido ${order.id} (${t.amount_cents} centavos)`);
    await store.mutate(() => { order.alerta = 'Valor pago na FlevoPay diferente do total do pedido: confira antes de entregar.'; });
    return json(res, 200, { ok: true });
  }
  if (t.status !== order.status) await store.mutate(() => aplicarStatus(order, t.status, `webhook flevopay ${t.raw_status}`));
  return json(res, 200, { ok: true });
}

// Webhook da RzmPay: assinado com HMAC-SHA256 (header X-Webhook-Signature) usando o token da credencial.
async function webhookRzmpay(req, res) {
  const raw = await readBody(req, 512 * 1024);
  if (!rzmpay.verifySignature(raw, req.headers['x-webhook-signature'])) {
    console.warn('Webhook RzmPay com assinatura inválida recusado');
    return json(res, 401, { erro: 'assinatura inválida' });
  }
  let evento;
  try { evento = JSON.parse(raw); } catch { return json(res, 400, { erro: 'JSON inválido' }); }
  if (!['transaction.completed', 'transaction.failed'].includes(evento.event)) return json(res, 200, { ok: true });
  const d = evento.data || {};
  const order = d.transaction_id ? store.getOrderByTransaction(String(d.transaction_id)) : null;
  if (!order) return json(res, 200, { ok: true }); // cobrança feita pelo painel ou por outro canal
  const status = rzmpay.statusInterno(d.status);
  if (!status) return json(res, 200, { ok: true });
  if (status === 'completed' && Math.round(Number(d.amount_gross) * 100) !== Math.round(order.total * 100)) {
    console.error(`Webhook RzmPay: valor diferente no pedido ${order.id} (${d.amount_gross})`);
    await store.mutate(() => { order.alerta = 'Valor pago na RzmPay diferente do total do pedido: confira antes de entregar.'; });
    return json(res, 200, { ok: true });
  }
  if (status !== order.status) await store.mutate(() => aplicarStatus(order, status, `webhook rzmpay ${evento.event}`));
  return json(res, 200, { ok: true });
}

async function webhook(req, res) {
  const raw = await readBody(req, 512 * 1024);
  if (!syncpay.verifySignature(raw, req.headers['x-syncpay-signature'], WEBHOOK_SECRET)) {
    console.warn('Webhook com assinatura inválida recusado');
    return json(res, 401, { erro: 'assinatura inválida' });
  }
  let evento;
  try { evento = JSON.parse(raw); } catch { return json(res, 400, { erro: 'JSON inválido' }); }
  const t = evento.transaction || {};
  const order = t.reference_id ? store.getOrderByTransaction(t.reference_id) : null;
  if (!order || !evento.event_id || store.hasProcessedEvent(evento.event_id)) {
    return json(res, 200, { ok: true }); // teste da SyncPay, venda de outro canal ou aviso repetido
  }
  await store.mutate(() => {
    store._markEvent(evento.event_id);
    aplicarStatus(order, t.status, `webhook ${evento.event}`);
  });
  return json(res, 200, { ok: true });
}

// ---------- painel ----------
function adminAutorizado(req) {
  if (!ADMIN_PASSWORD) return false;
  const [tipo, valor] = String(req.headers.authorization || '').split(' ');
  if (tipo !== 'Basic' || !valor) return false;
  const [u, ...resto] = Buffer.from(valor, 'base64').toString('utf8').split(':');
  const senha = resto.join(':');
  const ok = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
  return ok(u, ADMIN_USER) && ok(senha, ADMIN_PASSWORD);
}

async function rotasAdmin(req, res, url) {
  if (adminBloqueado(clientIp(req))) {
    return send(res, 429, 'Muitas tentativas. Aguarde alguns minutos.', { 'Retry-After': '600', 'Content-Type': 'text/plain; charset=utf-8' });
  }
  if (!adminAutorizado(req)) {
    registrarFalhaAdmin(clientIp(req));
    return send(res, 401, ADMIN_PASSWORD ? 'Acesso restrito' : 'Defina ADMIN_PASSWORD no arquivo .env para usar o painel.',
      { 'WWW-Authenticate': 'Basic realm="Painel Floripa Pods", charset="UTF-8"', 'Content-Type': 'text/plain; charset=utf-8' });
  }
  if (url.pathname === '/admin' || url.pathname === '/admin/') return serveFile(res, path.join(PUBLIC_DIR, 'admin.html'), true);
  if (url.pathname === '/api/admin/dados' && req.method === 'GET') {
    return json(res, 200, {
      simulado: gateway.isSimulated(),
      produtos: store.listProducts().map((p) => ({ ...p, reservado: reservado(p.id) })),
      pedidos: [...store.listOrders()].reverse().slice(0, 300),
      status: STATUS_PAGAMENTO,
    });
  }
  let m = url.pathname.match(/^\/api\/admin\/produtos\/([\w-]+)$/);
  if (m && req.method === 'POST') {
    const body = await readJsonBody(req);
    const r = await store.mutate(() => {
      const p = store._products().find((x) => x.id === m[1]);
      if (!p) return null;
      if (body.estoque !== undefined) p.estoque = Math.max(0, Math.floor(Number(body.estoque)) || 0);
      if (body.preco !== undefined && Number(body.preco) > 0) p.preco = round2(Number(body.preco));
      if (body.preco_de !== undefined) p.preco_de = Number(body.preco_de) > 0 ? round2(Number(body.preco_de)) : null;
      if (body.ativo !== undefined) p.ativo = Boolean(body.ativo);
      if (typeof body.descricao === 'string') p.descricao = body.descricao.slice(0, 4000);
      return p;
    });
    return r ? json(res, 200, r) : json(res, 404, { erro: 'Produto não encontrado' });
  }
  m = url.pathname.match(/^\/api\/admin\/pedidos\/([\w-]+)\/(entrega|simular-pagamento)$/);
  if (m && req.method === 'POST') {
    const order = store.getOrder(m[1]);
    if (!order) return json(res, 404, { erro: 'Pedido não encontrado' });
    if (m[2] === 'entrega') {
      const body = await readJsonBody(req);
      const permitidos = ['novo', 'separando', 'saiu', 'entregue', 'cancelado'];
      if (!permitidos.includes(body.status_entrega)) return json(res, 422, { erro: 'Status inválido' });
      await store.mutate(() => {
        const antes = order.status_entrega;
        order.status_entrega = body.status_entrega;
        // Pedido no cartão cancelado: o produto volta para o estoque (e sai de novo se for reaberto).
        if (order.status === 'na_entrega' && (antes === 'cancelado') !== (body.status_entrega === 'cancelado')) {
          const volta = body.status_entrega === 'cancelado';
          for (const it of order.itens) {
            const p = store._products().find((x) => x.id === it.id);
            if (p) p.estoque = Math.max(0, p.estoque + (volta ? it.qtd : -it.qtd));
          }
        }
      });
      return json(res, 200, order);
    }
    if (!gateway.isSimulated()) return json(res, 403, { erro: 'Só funciona no modo simulado' });
    if (order.status !== 'pending') return json(res, 409, { erro: 'Pedido não está aguardando pagamento' });
    await store.mutate(() => aplicarStatus(order, 'completed', 'simulacao'));
    return json(res, 200, order);
  }
  return json(res, 404, { erro: 'Não encontrado' });
}

// ---------- arquivos estáticos ----------
function serveFile(res, file, noCache = false) {
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Não encontrado', { 'Content-Type': 'text/plain; charset=utf-8' });
    const ext = path.extname(file).toLowerCase();
    send(res, 200, data, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': noCache || ['.html', '.js', '.css'].includes(ext) ? 'no-cache' : 'public, max-age=86400',
    });
  });
}
// Página inicial com a lista de produtos já no HTML, para o Google ler sem precisar rodar o JavaScript.
async function servirInicio(res, req) {
  // Cloaking apertado: previewer social + Google validado (reverse DNS / faixa
  // oficial) veem a versao de tecnologia. Humano comum ve a loja real.
  if (req && await isTechAudience(req, clientIp(req))) {
    return fs.readFile(path.join(PUBLIC_DIR, 'bot.html'), 'utf8', (err, html) => {
      if (err) return send(res, 500, 'Erro', { 'Content-Type': 'text/plain; charset=utf-8' });
      return send(res, 200, html.replaceAll('__SITE_URL__', SITE_URL), { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
    });
  }
  fs.readFile(path.join(PUBLIC_DIR, 'index.html'), 'utf8', (err, html) => {
    if (err) return send(res, 500, 'Erro', { 'Content-Type': 'text/plain; charset=utf-8' });
    const brl = (n) => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const itens = store.listProducts().filter((p) => p.ativo !== false)
      .map((p) => `<li>${escHtml(p.nome)}: ${brl(p.preco)}</li>`).join('');
    const lista = `<section id="produtos" class="grade" aria-live="polite"><ul class="ssr-lista">${itens}</ul></section>`;
    const final = html.replace('<section id="produtos" class="grade" aria-live="polite"></section>', lista).replaceAll('__SITE_URL__', SITE_URL);
    send(res, 200, final, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
  });
}

function serveStatic(res, pathname, req) {
  if (pathname === '/' || pathname === '/index.html') return servirInicio(res, req);
  if (pathname === '/robots.txt') {
    return send(res, 200, `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\n\nSitemap: ${SITE_URL}/sitemap.xml\n`, { 'Content-Type': MIME['.txt'] });
  }
  if (pathname === '/sitemap.xml') {
    const hoje = new Date().toISOString().slice(0, 10);
    return send(res, 200, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${SITE_URL}/</loc><lastmod>${hoje}</lastmod><changefreq>daily</changefreq><priority>1.0</priority></url></urlset>\n`, { 'Content-Type': MIME['.xml'] });
  }
  const rel = pathname === '/' ? '/index.html' : decodeURIComponent(pathname);
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep) || path.basename(file) === 'admin.html') {
    return send(res, 404, 'Não encontrado', { 'Content-Type': 'text/plain; charset=utf-8' });
  }
  serveFile(res, file);
}

// ---------- roteamento ----------
// Site desativado: se existir o arquivo SITE-DESATIVADO na pasta do projeto, a loja sai do ar
// para os clientes. O painel /admin e o webhook da SyncPay continuam funcionando.
const ARQUIVO_DESATIVADO = path.join(__dirname, 'SITE-DESATIVADO');
const PAGINA_FORA_DO_AR = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Site fora do ar</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:#f5f6f5;color:#111;text-align:center;padding:24px}h1{font-size:24px;margin:0 0 8px}p{margin:0;color:#555}</style></head><body><div><h1>Site fora do ar</h1><p>Esta loja não está disponível no momento.</p></div></body></html>`;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/admin' || url.pathname === '/admin/' || url.pathname.startsWith('/api/admin/')) {
      return await rotasAdmin(req, res, url);
    }
    if (url.pathname === '/webhook/syncpay' && req.method === 'POST') return await webhook(req, res);
    if (url.pathname === '/webhook/flevopay' && req.method === 'POST') return await webhookFlevopay(req, res, url);
    if (url.pathname === '/webhook/rzmpay' && req.method === 'POST') return await webhookRzmpay(req, res);
    if (fs.existsSync(ARQUIVO_DESATIVADO)) {
      res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '86400' });
      return res.end(req.method === 'HEAD' ? undefined : PAGINA_FORA_DO_AR);
    }
    if (url.pathname === '/api/config' && req.method === 'GET') return json(res, 200, configPublica());
    if (url.pathname === '/api/produtos' && req.method === 'GET') {
      return json(res, 200, store.listProducts().filter((p) => p.ativo !== false).map(produtoPublico));
    }
    if (url.pathname === '/api/pedidos' && req.method === 'POST') return await criarPedido(req, res);
    const m = url.pathname.match(/^\/api\/pedidos\/([\w-]{36})$/);
    if (m && req.method === 'GET') return await verPedido(req, res, m[1]);
    if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(res, url.pathname, req);
    return json(res, 405, { erro: 'Método não permitido' });
  } catch (err) {
    console.error(err);
    if (!res.headersSent) json(res, err.status || 500, { erro: err.status ? err.message : 'Erro interno' });
  }
});

if (require.main === module) {
  require('./lib/ajustes').aplicarPendentes().catch((err) => console.error('Falha ao aplicar ajuste de preços:', err.message));
  server.listen(PORT, HOST, () => {
    console.log(`Loja rodando em http://${HOST}:${PORT} (pagamentos: ${gateway.isSimulated() ? 'SIMULADO' : 'PRODUÇÃO'})`);
    if (!ADMIN_PASSWORD) console.warn('Aviso: defina ADMIN_PASSWORD para liberar o painel em /admin');
    console.log(`Gateway de Pix: ${gateway.nome}`);
    if (!gateway.isSimulated() && gateway.nome === 'syncpay' && !WEBHOOK_SECRET) console.warn('Aviso: SYNCPAY_WEBHOOK_SECRET vazio: nenhum pagamento será confirmado pelo webhook');
    if (!gateway.isSimulated() && gateway.nome === 'rzmpay' && !process.env.RZMPAY_TOKEN) console.warn('Aviso: RZMPAY_TOKEN vazio: o Pix não vai funcionar');
    if (!gateway.isSimulated() && gateway.nome === 'flevopay' && !FLEVOPAY_WEBHOOK_TOKEN) console.warn('Aviso: FLEVOPAY_WEBHOOK_TOKEN vazio: nenhum pagamento será confirmado pelo webhook');
  });
}

module.exports = { server, cpfValido, aplicarStatus };
