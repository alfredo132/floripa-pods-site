// Testa as credenciais da RzmPay: consulta o saldo da conta ligada ao token.
// Uso no servidor: npm run testar-rzmpay
const { getBalance } = require('../lib/rzmpay');

(async () => {
  try {
    const r = await getBalance();
    console.log(`OK: token aceito pela RzmPay (saldo disponível: R$ ${Number(r.data?.available ?? 0).toFixed(2)}).`);
  } catch (err) {
    console.error('FALHOU:', err.message);
    if (err.status === 403) console.error('A credencial precisa das permissões "Gerar cobrança", "Consultar transações" e "Consultar saldo".');
    else console.error('Confira o Client ID e o token (começa com nxp_) da credencial no painel da RzmPay.');
    process.exit(1);
  }
})();
