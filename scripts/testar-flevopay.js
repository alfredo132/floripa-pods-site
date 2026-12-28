// Testa a chave da FlevoPay: pede os dados do vendedor ligado à chave.
// Uso no servidor: npm run testar-flevopay
const { getSeller } = require('../lib/flevopay');

(async () => {
  try {
    const v = await getSeller();
    console.log(`OK: chave aceita pela FlevoPay (conta: ${v.company_name || v.name || 'sem nome'}).`);
  } catch (err) {
    console.error('FALHOU:', err.message);
    if (err.data) console.error('Resposta da FlevoPay:', JSON.stringify(err.data).slice(0, 300));
    console.error('Confira a FLEVOPAY_API_KEY no .env (painel da FlevoPay > Configurações e API > Chave Secreta).');
    process.exit(1);
  }
})();
