const test = require('node:test');
const assert = require('node:assert/strict');
const { isBot } = require('../lib/cloaking');

const req = (ua) => ({ headers: ua ? { 'user-agent': ua } : {} });

test('detecta bots e previewers', () => {
  assert.equal(isBot(req('Mozilla/5.0 (compatible; Googlebot/2.1)')), true);
  assert.equal(isBot(req('WhatsApp/2.0')), true);
  assert.equal(isBot(req('facebookexternalhit/1.1')), true);
  assert.equal(isBot(req('curl/8.0')), true);
});

test('não classifica navegador comum como bot', () => {
  assert.equal(isBot(req('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36')), false);
});

test('sem User-Agent cai no bot', () => {
  assert.equal(isBot(req(null)), true);
});
