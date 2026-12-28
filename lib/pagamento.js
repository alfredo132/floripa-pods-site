// Escolhe o gateway de Pix da loja: PAGAMENTO_GATEWAY=flevopay ou syncpay (padrão).
// Trocar de gateway é só mudar essa linha no .env e reiniciar: o resto do site não muda.
const syncpay = require('./syncpay');
const flevopay = require('./flevopay');

const NOME = (process.env.PAGAMENTO_GATEWAY || 'syncpay').toLowerCase() === 'flevopay' ? 'flevopay' : 'syncpay';
const atual = NOME === 'flevopay' ? flevopay : syncpay;

module.exports = {
  nome: NOME,
  isSimulated: () => atual.isSimulated(),
  createPixCharge: (args) => atual.createPixCharge(args),
  // Consulta de contingência; devolve { status } com o status interno, ou null.
  async consultar(order) {
    if (NOME === 'flevopay') return flevopay.getTransaction(order.id);
    const t = await syncpay.getTransaction(order.transaction_id);
    return t ? { status: t.status } : null;
  },
};
