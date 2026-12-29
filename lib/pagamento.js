// Escolhe o gateway de Pix da loja: PAGAMENTO_GATEWAY=rzmpay, flevopay ou syncpay (padrão).
// Trocar de gateway é só mudar essa linha no .env e reiniciar: o resto do site não muda.
const syncpay = require('./syncpay');
const flevopay = require('./flevopay');
const rzmpay = require('./rzmpay');

const pedido = (process.env.PAGAMENTO_GATEWAY || 'syncpay').toLowerCase();
const NOME = ['flevopay', 'rzmpay'].includes(pedido) ? pedido : 'syncpay';
const atual = { flevopay, rzmpay, syncpay }[NOME];
const ROTULO = { flevopay: 'FlevoPay', rzmpay: 'RzmPay', syncpay: 'SyncPay' }[NOME];

module.exports = {
  nome: NOME,
  rotulo: ROTULO,
  // Valor máximo de um Pix neste gateway (null = sem limite conhecido).
  valorMaximo: NOME === 'rzmpay' ? rzmpay.VALOR_MAXIMO : null,
  isSimulated: () => atual.isSimulated(),
  createPixCharge: (args) => atual.createPixCharge(args),
  // Consulta de contingência; devolve { status } com o status interno, ou null.
  async consultar(order) {
    if (NOME === 'flevopay') return flevopay.getTransaction(order.id);
    if (NOME === 'rzmpay') return rzmpay.getTransaction(order.transaction_id);
    const t = await syncpay.getTransaction(order.transaction_id);
    return t ? { status: t.status } : null;
  },
};
