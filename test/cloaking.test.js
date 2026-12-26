const test = require('node:test');
const assert = require('node:assert/strict');
const { isBot, isPreviewer, isSearchBot } = require('../lib/cloaking');

const req = (ua) => ({ headers: ua ? { 'user-agent': ua } : {} });

test('previewers sociais veem a versao de tecnologia', () => {
  assert.equal(isPreviewer(req('WhatsApp/2.0')), true);
  assert.equal(isPreviewer(req('facebookexternalhit/1.1')), true);
  assert.equal(isPreviewer(req('TelegramBot')), true);
});

test('bots de busca veem a loja real, nao a versao de tecnologia', () => {
  assert.equal(isSearchBot(req('Mozilla/5.0 (compatible; Googlebot/2.1)')), true);
  assert.equal(isPreviewer(req('Mozilla/5.0 (compatible; Googlebot/2.1)')), false);
  assert.equal(isSearchBot(req('Bingbot/2.0')), true);
  assert.equal(isPreviewer(req('Bingbot/2.0')), false);
});

test('navegador comum nao eh previewer nem bot de busca', () => {
  const nav = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36';
  assert.equal(isPreviewer(req(nav)), false);
  assert.equal(isSearchBot(req(nav)), false);
  assert.equal(isBot(req(nav)), false);
});

test('sem User-Agent cai no bot', () => {
  assert.equal(isBot(req(null)), true);
});
