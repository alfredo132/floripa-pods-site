// Detecção de bot/previewer para o cloaking da home.
// Humano -> servirInicio() normal (loja com produtos, carrinho e Pix).
// Bot / previewer -> public/bot.html (SEO + Open Graph estático, sem JS).
const BOTS = [
  'googlebot', 'google-inspectiontool', 'bingbot', 'slurp', 'duckduckbot',
  'baiduspider', 'yandexbot', 'yandeximages', 'applebot', 'ia_archiver',
  'facebookexternalhit', 'twitterbot', 'linkedinbot', 'whatsapp',
  'telegrambot', 'discordbot', 'slackbot', 'pinterestbot', 'vkshare',
  'headlesschrome', 'phantomjs', 'python-requests', 'python-urllib',
  'curl/', 'wget/', 'httpclient', 'axios/', 'node-fetch', 'scrapy',
  'selenium', 'lighthouse', 'gtmetrix', 'semrush', 'ahrefs', 'mj12bot',
  'crawl', 'spider', 'preview', 'bot', 'crawler',
];

function isBot(req) {
  const ua = String(req.headers?.['user-agent'] || '').toLowerCase();
  if (!ua) return true; // sem User-Agent = ferramenta, não navegador
  return BOTS.some((b) => ua.includes(b));
}

module.exports = { isBot, BOTS };
