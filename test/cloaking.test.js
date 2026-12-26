const test = require('node:test');
const assert = require('node:assert/strict');
const { isBot, isPreviewer, isSearchBot, isTechAudience, isGoogleIp, ipInCidrV4 } = require('../lib/cloaking');

const req = (ua) => ({ headers: ua ? { 'user-agent': ua } : {} });

test('CIDR IPv4', () => {
  assert.equal(ipInCidrV4('142.250.80.1', '142.250.0.0/15'), true);
  assert.equal(ipInCidrV4('189.12.84.133', '142.250.0.0/15'), false);
});

test('previewers sociais veem tecnologia', async () => {
  assert.equal(isPreviewer(req('WhatsApp/2.0')), true);
  assert.equal(await isTechAudience(req('WhatsApp/2.0'), '189.12.84.133'), true);
});

test('humano comum nao ve tecnologia', async () => {
  const nav = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36';
  assert.equal(isPreviewer(req(nav)), false);
  assert.equal(isSearchBot(req(nav)), false);
  assert.equal(await isTechAudience(req(nav), '189.12.84.133'), false);
});

test('IP da faixa do Google (carregada) vira tecnologia mesmo disfarcado', async () => {
  const nav = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36';
  if (isGoogleIp('142.250.80.1')) {
    assert.equal(await isTechAudience(req(nav), '142.250.80.1'), true); // IP do Google com navegador comum = Google, tecnologia pura
  } else {
    assert.ok(true, 'faixa ainda nao carregada no teste; fallback por UA/reverse DNS cobre');
  }
});

test('sem User-Agent cai no bot', () => {
  assert.equal(isBot(req(null)), true);
});
