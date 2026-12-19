// Cliente da API da SyncPay (https://docs.syncpayments.com.br).
// Com SYNCPAY_MODE=simulado, nada é enviado à SyncPay: as cobranças são falsas,
// para testar o site antes de ter a conta e o servidor prontos.
const crypto = require('node:crypto');

const BASE = process.env.SYNCPAY_BASE_URL || 'https://api.syncpayments.com.br';
const MODE = (process.env.SYNCPAY_MODE || 'simulado').toLowerCase();
const CLIENT_ID = process.env.SYNCPAY_CLIENT_ID || '';
const CLIENT_SECRET = process.env.SYNCPAY_CLIENT_SECRET || '';

const isSimulated = () => MODE !== 'producao';

let cachedToken = null; // { value, expiresAt }

async function request(method, path, body, { auth = true } = {}) {
  const headers = { Accept: 'application/json' };
  if (body) headers['Content-Type'] = 'application/json';
  if (auth) headers.Authorization = `Bearer ${await getToken()}`;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 500) }; }
  if (!res.ok) {
    const err = new Error(`SyncPay ${method} ${path} respondeu ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

// O token vale 1 hora: reaproveitamos até faltar 5 minutos para vencer.
async function getToken() {
  if (cachedToken && Date.now() < cachedToken.expiresAt - 5 * 60 * 1000) return cachedToken.value;
  if (!CLIENT_ID || !CLIENT_SECRET) throw new Error('SYNCPAY_CLIENT_ID e SYNCPAY_CLIENT_SECRET não configurados');
  const data = await request('POST', '/api/partner/v1/auth-token',
    { client_id: CLIENT_ID, client_secret: CLIENT_SECRET }, { auth: false });
  cachedToken = {
    value: data.access_token,
    expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000,
  };
  return cachedToken.value;
}

// Cria a cobrança Pix. Não repetir automaticamente: cada chamada cria uma cobrança nova.
async function createPixCharge({ amount, description, client }) {
  if (isSimulated()) {
    return {
      identifier: `sim-${crypto.randomUUID()}`,
      pix_code: `00020126580014br.gov.bcb.pix0136SIMULADO-${crypto.randomUUID()}5204000053039865802BR5913FLORIPA PODS6013FLORIANOPOLIS6304ABCD`,
    };
  }
  const data = await request('POST', '/api/partner/v1/cash-in', {
    amount: Number(amount.toFixed(2)),
    description,
    client,
  });
  return { identifier: data.identifier, pix_code: data.pix_code };
}

// Consulta de contingência (no máximo 5 por transação, regra da SyncPay).
async function getTransaction(referenceId) {
  if (isSimulated()) return null;
  const data = await request('GET', `/api/partner/v2/transactions/${encodeURIComponent(referenceId)}`);
  return data?.data?.transaction || null;
}

// Cadastra o webhook com o evento "transaction" (o único assinado).
async function createWebhook(url) {
  return request('POST', '/api/partner/v1/webhooks', {
    title: 'Pedidos do site',
    url,
    event: 'transaction',
    trigger_all_products: true,
  });
}

// Valida o header X-SyncPay-Signature: "t=<unix>,v1=<hex>",
// HMAC-SHA256 de "{t}.{corpo bruto}" com o segredo do webhook.
function verifySignature(rawBody, header, secret, nowSec = Date.now() / 1000) {
  if (!header || !secret) return false;
  const parts = {};
  for (const piece of String(header).split(',')) {
    const i = piece.indexOf('=');
    if (i > 0) parts[piece.slice(0, i).trim()] = piece.slice(i + 1).trim();
  }
  const t = Number(parts.t);
  if (!t || Math.abs(nowSec - t) > 300) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${parts.t}.${rawBody}`).digest('hex');
  const received = parts.v1 || '';
  return received.length === expected.length
    && crypto.timingSafeEqual(Buffer.from(received), Buffer.from(expected));
}

module.exports = { isSimulated, createPixCharge, getTransaction, createWebhook, verifySignature, getToken };
