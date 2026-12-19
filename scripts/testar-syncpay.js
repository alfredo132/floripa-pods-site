// Testa as credenciais da SyncPay: gera um token e mostra o resultado.
// Uso no servidor: npm run testar-syncpay
const { getToken } = require('../lib/syncpay');

(async () => {
  try {
    const token = await getToken();
    console.log(`OK: credenciais aceitas pela SyncPay (token gerado, ${token.length} caracteres).`);
  } catch (err) {
    console.error('FALHOU:', err.message);
    if (err.data) console.error('Resposta da SyncPay:', JSON.stringify(err.data));
    console.error('Confira: SYNCPAY_CLIENT_ID e SYNCPAY_CLIENT_SECRET no .env, e se o IP desta VPS está em IPs Autorizados no painel da SyncPay.');
    process.exit(1);
  }
})();
