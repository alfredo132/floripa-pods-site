// Diagnóstico da FlevoPay: tenta gerar 3 Pix de R$ 10 com formatos diferentes de pedido
// e mostra o que a FlevoPay respondeu em cada um. Nenhum Pix é pago: só gera o QR code.
// Uso na VPS:  cd /opt/loja && node --env-file=.env scripts/diagnostico-flevopay.js
const readline = require('node:readline/promises');

const BASE = (process.env.FLEVOPAY_BASE_URL || 'https://pagamento-processador.org.ua').replace(/\/+$/, '');
const KEY = process.env.FLEVOPAY_API_KEY || '';

(async () => {
  if (!KEY) { console.error('FLEVOPAY_API_KEY não está no .env. Rode antes: bash scripts/ligar-flevopay.sh'); process.exit(1); }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const so = (s) => String(s).replace(/\D/g, '');
  const nome = (await rl.question('Seu nome completo: ')).trim();
  const cpf = so(await rl.question('Seu CPF (só números): '));
  const email = (await rl.question('Seu e-mail: ')).trim();
  const tel = so(await rl.question('Seu celular com DDD (só números): '));
  rl.close();
  const customer = { name: nome, email, document: cpf, phone: tel };
  const ref = () => `diag-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const variantes = [
    ['A: igual ao exemplo da documentação', { amount: 1000, description: 'Pedido teste', reference: ref(), source: 'api_externa', customer }],
    ['B: com moeda e método', { amount: 1000, currency: 'BRL', payment_method: 'pix', description: 'Pedido teste', reference: ref(), source: 'api_externa', customer }],
    ['C: com endereço', { amount: 1000, description: 'Pedido teste', reference: ref(), source: 'api_externa', customer,
      address: { street: 'Rua Felipe Schmidt', number: '100', neighborhood: 'Centro', city: 'Florianópolis', state: 'SC', zipcode: '88010000' } }],
  ];
  for (const [nomeVar, corpo] of variantes) {
    try {
      const r = await fetch(`${BASE}/api/v1/transaction`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-API-Key': KEY },
        body: JSON.stringify(corpo), signal: AbortSignal.timeout(25000),
      });
      const t = await r.text();
      let d; try { d = JSON.parse(t); } catch { d = { raw: t.slice(0, 200) }; }
      const ok = r.ok && d.qr_code;
      console.log(`\n${nomeVar}\n  HTTP ${r.status} ${ok ? 'GEROU O PIX' : 'FALHOU'}`);
      if (!ok) console.log('  Resposta:', JSON.stringify({ ...d, qr_code: undefined, qr_code_base64: undefined }).slice(0, 300));
    } catch (e) { console.log(`\n${nomeVar}\n  Erro de conexão: ${e.message}`); }
  }
  console.log('\nMande um print desta tela. (Os Pix de teste não foram pagos e expiram sozinhos.)');
})();
