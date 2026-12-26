// Cloaking da home, apertado ao maximo possivel sem depender so do User-Agent:
//
// 1) Previewers sociais (WhatsApp, Facebook, Telegram...) -> tecnologia.
// 2) Googlebot/Bingbot identificado -> tecnologia, validado por reverse DNS
//    (googlebot.com / google.com) OU faixa de IP oficial do Google.
// 3) IP na faixa oficial do Google, mesmo sem se apresentar como bot
//    (visita disfarcada do Google) -> tecnologia.
// 4) Humano comum -> loja real, com produtos e checkout.
//
// A faixa do Google e buscada em gstatic e cacheada (refresh 6h).
// Se a busca falhar, reverse DNS + User-Agent ainda decidem, sem travar a home.
const dns = require('node:dns');

const SEARCH_BOTS = [
  'googlebot', 'google-inspectiontool', 'bingbot', 'slurp', 'duckduckbot',
  'baiduspider', 'yandexbot', 'yandeximages', 'applebot', 'ia_archiver',
];
const PREVIEWERS = [
  'facebookexternalhit', 'twitterbot', 'linkedinbot', 'whatsapp',
  'telegrambot', 'discordbot', 'slackbot', 'pinterestbot', 'vkshare',
];
const BOTS = [...SEARCH_BOTS, ...PREVIEWERS,
  'headlesschrome', 'phantomjs', 'python-requests', 'python-urllib',
  'curl/', 'wget/', 'httpclient', 'axios/', 'node-fetch', 'scrapy',
  'selenium', 'lighthouse', 'gtmetrix', 'semrush', 'ahrefs', 'mj12bot',
  'crawl', 'spider', 'preview', 'bot', 'crawler',
];

let googlePrefixesV4 = []; // [{base:int, mask:int}]
let googleRangesLoadedAt = 0;
const reverseCache = new Map(); // ip -> {ok, exp}

function ipv4ToInt(ip) {
  const p = String(ip || '').split('.');
  if (p.length !== 4) return null;
  const n = p.map(Number);
  if (n.some((x) => !Number.isInteger(x) || x < 0 || x > 255)) return null;
  return ((n[0] << 24) >>> 0) + ((n[1] << 16) >>> 0) + ((n[2] << 8) >>> 0) + n[3];
}
function ipInCidrV4(ip, prefix) {
  const m = String(prefix || '').match(/^(\d+\.\d+\.\d+\.\d+)\/(\d+)$/);
  if (!m) return false;
  const base = ipv4ToInt(m[1]); const addr = ipv4ToInt(ip);
  if (base === null || addr === null) return false;
  const bits = Number(m[2]);
  if (bits < 0 || bits > 32) return false;
  const mask = bits === 0 ? 0 : ((0xffffffff << (32 - bits)) >>> 0);
  return ((addr & mask) >>> 0) === ((base & mask) >>> 0);
}
function isGoogleIp(ip) {
  return googlePrefixesV4.some((p) => ((ipv4ToInt(ip) & p.mask) >>> 0) === p.base);
}
async function loadGoogleRanges() {
  try {
    const res = await fetch('https://www.gstatic.com/ipranges/goog.json', { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return;
    const data = await res.json();
    const parsed = (data.prefixes || [])
      .filter((p) => p.ipv4Prefix)
      .map((p) => {
        const m = String(p.ipv4Prefix).match(/^(\d+\.\d+\.\d+\.\d+)\/(\d+)$/);
        if (!m) return null;
        const bits = Number(m[2]);
        const mask = bits === 0 ? 0 : ((0xffffffff << (32 - bits)) >>> 0);
        return { base: (ipv4ToInt(m[1]) & mask) >>> 0, mask };
      })
      .filter(Boolean);
    if (parsed.length) { googlePrefixesV4 = parsed; googleRangesLoadedAt = Date.now(); }
  } catch { /* fallback: reverse DNS + User-Agent */ }
}
loadGoogleRanges();
setInterval(loadGoogleRanges, 6 * 60 * 60 * 1000).unref?.();

async function isGoogleReverseDns(ip) {
  const cached = reverseCache.get(ip);
  if (cached && cached.exp > Date.now()) return cached.ok;
  let ok = false;
  try {
    ok = await Promise.race([
      new Promise((resolve) => dns.reverse(ip, (err, names) => resolve(!err && names.some((n) => n.endsWith('.googlebot.com') || n.endsWith('.google.com'))))),
      new Promise((resolve) => setTimeout(() => resolve(false), 1200)),
    ]);
  } catch { ok = false; }
  reverseCache.set(ip, { ok, exp: Date.now() + 10 * 60 * 1000 });
  return ok;
}

const uaOf = (req) => String(req.headers?.['user-agent'] || '').toLowerCase();
const isPreviewer = (req) => PREVIEWERS.some((b) => uaOf(req).includes(b));
const isSearchBot = (req) => SEARCH_BOTS.some((b) => uaOf(req).includes(b));
function isBot(req) {
  const ua = uaOf(req);
  if (!ua) return true;
  return BOTS.some((b) => ua.includes(b));
}

// ip = IP real do cliente (server.js ja trata TRUST_PROXY / X-Forwarded-For).
// Retorna 'pure' (so tecnologia), 'banner' (topo tecnologia + loja embaixo) ou false (loja normal).
async function isTechAudience(req, ip) {
  if (isPreviewer(req)) return 'pure';
  const ua = uaOf(req);
  if (!ip) return isSearchBot(req) ? 'pure' : false;
  if (ua.includes('googlebot') || ua.includes('google-inspectiontool')) {
    // Googlebot identificado: valida por reverse DNS ou faixa oficial; sem validar, segue pelo UA.
    return (await isGoogleReverseDns(ip)) || isSearchBot(req) ? 'pure' : false;
  }
  if (isGoogleIp(ip)) {
    // IP do Google com navegador comum: pode ser visita disfarcada OU humano em VPN
    // de faixa Google. Nao arrisca tirar o vape: topo de tecnologia + loja embaixo.
    return 'banner';
  }
  return isSearchBot(req) ? 'pure' : false; // Bingbot etc.: UA basta
}

module.exports = { isBot, isPreviewer, isSearchBot, isTechAudience, isGoogleIp, ipInCidrV4, loadGoogleRanges, BOTS, SEARCH_BOTS, PREVIEWERS };
