// Cloaking da home, com duas pistas separadas:
//
// 1) Busca (Googlebot, Bingbot, ...) -> loja real, com SSR de produtos.
//    O Google tambem navega sem se identificar como bot e renderiza JS,
//    entao a versao de busca nao deve divergir muito da versao humana.
// 2) Previewers sociais (WhatsApp, Facebook, Telegram, ...) -> public/bot.html
//    (tecnologia, sem nicotina). Eles leem Open Graph, nao executam a loja.
// 3) Ferramentas/headless -> loja real.
//
// Humano -> servirInicio() normal, com carrinho e Pix.
const SEARCH_BOTS = [
  'googlebot', 'google-inspectiontool', 'bingbot', 'slurp', 'duckduckbot',
  'baiduspider', 'yandexbot', 'yandeximages', 'applebot', 'ia_archiver',
];

const PREVIEWERS = [
  'facebookexternalhit', 'twitterbot', 'linkedinbot', 'whatsapp',
  'telegrambot', 'discordbot', 'slackbot', 'pinterestbot', 'vkshare',
];

// Mantido para compatibilidade/testes antigos: bot ou previewer.
const BOTS = [...SEARCH_BOTS, ...PREVIEWERS,
  'headlesschrome', 'phantomjs', 'python-requests', 'python-urllib',
  'curl/', 'wget/', 'httpclient', 'axios/', 'node-fetch', 'scrapy',
  'selenium', 'lighthouse', 'gtmetrix', 'semrush', 'ahrefs', 'mj12bot',
  'crawl', 'spider', 'preview', 'bot', 'crawler',
];

function uaOf(req) {
  return String(req.headers?.['user-agent'] || '').toLowerCase();
}

function isPreviewer(req) {
  const ua = uaOf(req);
  return PREVIEWERS.some((b) => ua.includes(b));
}

function isSearchBot(req) {
  const ua = uaOf(req);
  return SEARCH_BOTS.some((b) => ua.includes(b));
}

function isBot(req) {
  const ua = uaOf(req);
  if (!ua) return true; // sem User-Agent = ferramenta, nao navegador
  return BOTS.some((b) => ua.includes(b));
}

module.exports = { isBot, isPreviewer, isSearchBot, BOTS, SEARCH_BOTS, PREVIEWERS };
