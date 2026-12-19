// Cadastra na SyncPay o webhook que confirma os pagamentos do site.
// Uso no servidor: npm run criar-webhook -- https://seudominio.com.br
const { createWebhook } = require('../lib/syncpay');

(async () => {
  const dominio = (process.argv[2] || '').replace(/\/+$/, '');
  if (!/^https:\/\/[^/]+$/.test(dominio)) {
    console.error('Informe o endereço do site com https, por exemplo: npm run criar-webhook -- https://seudominio.com.br');
    process.exit(1);
  }
  try {
    const r = await createWebhook(`${dominio}/webhook/syncpay`);
    console.log(`Webhook criado (id ${r.id}) para ${r.url}`);
    console.log(`Teste da SyncPay: ${r.test_delivery?.status} ${r.test_delivery?.message || ''}`);
    console.log('\nCopie a linha abaixo para o arquivo .env e reinicie o site (pm2 restart loja):\n');
    console.log(`SYNCPAY_WEBHOOK_SECRET=${r.token}\n`);
    console.log('Este segredo só aparece agora. Guarde-o.');
  } catch (err) {
    console.error('FALHOU:', err.message, JSON.stringify(err.data || {}));
    process.exit(1);
  }
})();
