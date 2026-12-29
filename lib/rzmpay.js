// Cliente da API da RzmPay (documentação: https://docs.rzmpay.com).
// Com RZMPAY_MODE=simulado, nada é enviado à RzmPay: as cobranças são falsas.
// Os webhooks da RzmPay vêm assinados (HMAC-SHA256 do corpo com o token da credencial).
const crypto = require('node:crypto');

const BASE = (process.env.RZMPAY_BASE_URL || 'https://api.rzmpay.com/api/v1').replace(/\/+$/, '');
const MODE = (process.env.RZMPAY_MODE || 'simulado').toLowerCase();
const TOKEN = process.env.RZMPAY_TOKEN || '';
const CLIENT_ID = process.env.RZMPAY_CLIENT_ID || '';
const VALOR_MAXIMO = 300; // limite da RzmPay por cobrança, em reais

const isSimulated = () => MODE !== 'producao';

// Status da RzmPay -> status interno da loja. Só "completed" é pago.
const STATUS = {
  pending: 'pending',
  processing: 'pending',
  completed: 'completed',
  expired: 'failed',
  cancelled: 'failed',
  canceled: 'failed',
  failed: 'failed',
  refunded: 'refunded',
  chargeback: 'chargeback',
};
const statusInterno = (s) => STATUS[String(s || '').toLowerCase()] || null;

async function request(method, caminho, body) {
  if (!TOKEN) throw new Error('RZMPAY_TOKEN não configurado');
  const headers = { Accept: 'application/json', Authorization: `Bearer ${TOKEN}` };
  if (CLIENT_ID) headers['X-Client-ID'] = CLIENT_ID;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${BASE}${caminho}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(40000), // a RzmPay pode levar até ~30 s
  });
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text.slice(0, 300) }; }
  if (!res.ok || data.success === false) {
    const err = new Error(`RzmPay ${method} ${caminho} respondeu ${res.status} ${JSON.stringify(data).slice(0, 300)}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

async function createPixCharge({ amount, description, client, reference }) {
  if (isSimulated()) {
    return { identifier: crypto.randomUUID(), pix_code: `00020126SIMULADO-RZMPAY-${reference}` };
  }
  const r = await request('POST', '/payments/pix', {
    amount: Math.round(amount * 100) / 100,
    payer_name: client.name,
    payer_email: client.email,
    payer_cpf: client.document,
    description: String(description || '').slice(0, 500),
    expires_in_minutes: 30,
  });
  const d = r.data || {};
  if (!d.transaction_uuid || !d.pix_code) throw new Error(`RzmPay não devolveu o Pix: ${JSON.stringify(r).slice(0, 300)}`);
  return { identifier: d.transaction_uuid, pix_code: d.pix_code };
}

async function getTransaction(uuid) {
  const r = await request('GET', `/payments/${encodeURIComponent(uuid)}`);
  const d = r.data || {};
  return { status: statusInterno(d.status), raw_status: d.status, amount: Number(d.amount) };
}

function verifySignature(raw, recebida) {
  if (!TOKEN || !recebida) return false;
  const esperada = crypto.createHmac('sha256', TOKEN).update(raw).digest('hex');
  const a = Buffer.from(String(recebida).trim().toLowerCase(), 'utf8');
  const b = Buffer.from(esperada, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const getBalance = () => request('GET', '/balance');

module.exports = { isSimulated, createPixCharge, getTransaction, verifySignature, statusInterno, getBalance, VALOR_MAXIMO };
