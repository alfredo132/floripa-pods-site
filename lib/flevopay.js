// Cliente da API da FlevoPay (documentação: https://app.flevopag.com/documentation).
// Com FLEVOPAY_MODE=simulado, nada é enviado à FlevoPay: as cobranças são falsas.
// A FlevoPay NÃO assina o webhook: o site só confia no status depois de consultar a API.
const crypto = require('node:crypto');

const BASE = (process.env.FLEVOPAY_BASE_URL || 'https://pagamento-processador.org.ua').replace(/\/+$/, '');
const MODE = (process.env.FLEVOPAY_MODE || 'simulado').toLowerCase();
const API_KEY = process.env.FLEVOPAY_API_KEY || '';

const isSimulated = () => MODE !== 'producao';

// Status da FlevoPay -> status interno da loja (os mesmos nomes usados com a SyncPay).
const STATUS = {
  pending: 'pending',
  processing: 'pending',
  under_review: 'pending',
  approved: 'completed',
  paid: 'completed',
  failed: 'failed',
  expired: 'failed',
  canceled: 'failed',
  cancelled: 'failed',
  refunded: 'refunded',
  chargeback: 'chargeback',
  disputed: 'chargeback',
};
const statusInterno = (s) => STATUS[String(s || '').toLowerCase()] || null;

async function request(method, pathAndQuery, body) {
  if (!API_KEY) throw new Error('FLEVOPAY_API_KEY não configurada');
  const headers = { Accept: 'application/json', 'X-API-Key': API_KEY };
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${BASE}${pathAndQuery}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 500) }; }
  if (!res.ok) {
    const err = new Error(`FlevoPay ${method} ${pathAndQuery.split('?')[0]} respondeu ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

// Cria a cobrança Pix. reference = id do pedido na loja (único por cobrança).
async function createPixCharge({ amount, description, client, reference, postbackUrl }) {
  if (isSimulated()) {
    return {
      identifier: reference,
      pix_code: `00020126580014br.gov.bcb.pix0136SIMULADO-${crypto.randomUUID()}5204000053039865802BR5913FLORIPA PODS6013FLORIANOPOLIS6304ABCD`,
    };
  }
  const corpo = {
    amount: Math.round(amount * 100), // a FlevoPay usa centavos
    currency: 'BRL',
    payment_method: 'pix',
    description,
    reference,
    source: 'api_externa',
    customer: { name: client.name, email: client.email, document: client.document, phone: client.phone },
  };
  if (postbackUrl) corpo.postback_url = postbackUrl;
  const data = await request('POST', '/api/v1/transaction', corpo);
  if (!data.qr_code) {
    const err = new Error('FlevoPay não devolveu o código Pix');
    err.data = data;
    throw err;
  }
  return { identifier: reference, pix_code: data.qr_code, flevopay_id: data.transaction_id ?? null };
}

// Consulta a cobrança pela nossa referência. Devolve { status (interno), amount_cents } ou null.
async function getTransaction(reference) {
  if (isSimulated()) return null;
  const data = await request('GET', `/api/v1/query?action=list_transactions&external_id=${encodeURIComponent(reference)}`);
  const lista = Array.isArray(data) ? data : (Array.isArray(data?.data) ? data.data : []);
  const t = lista.find((x) => String(x.external_id) === String(reference)) || null;
  if (!t) return null;
  return { status: statusInterno(t.status), amount_cents: Number(t.amount), raw_status: t.status };
}

// Confere o token secreto que vai na URL do webhook (comparação em tempo constante).
function tokenValido(recebido, esperado) {
  if (!recebido || !esperado) return false;
  const a = Buffer.from(String(recebido));
  const b = Buffer.from(String(esperado));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Teste das credenciais: dados do vendedor ligados à chave.
const getSeller = () => request('GET', '/api/v1/seller');

module.exports = { isSimulated, createPixCharge, getTransaction, tokenValido, statusInterno, getSeller };
