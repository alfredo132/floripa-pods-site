#!/usr/bin/env bash
# Liga os pagamentos de verdade: cadastra o webhook na SyncPay, guarda o segredo dele no .env,
# troca a loja para SYNCPAY_MODE=producao e reinicia. Rode como root na VPS, depois do HTTPS ativo:
#   bash /opt/loja/scripts/ligar-pagamentos-reais.sh
# Para voltar ao modo de teste: troque SYNCPAY_MODE=producao por simulado no .env e rode pm2 restart loja --update-env
set -euo pipefail
ENV=/opt/loja/.env
cd /opt/loja

DOM=$(awk '/server_name/ {for (i=2;i<=NF;i++) {gsub(";","",$i); if ($i!="_" && $i !~ /^www\./) {print $i; exit}}}' /etc/nginx/sites-available/loja 2>/dev/null || true)
[ -n "$DOM" ] || { echo "Não achei o domínio na configuração. Rode antes: bash scripts/instalar-vps.sh"; exit 1; }
echo "Domínio: $DOM"

grep -q '^SYNCPAY_CLIENT_SECRET=..*' "$ENV" || { echo "A chave da SyncPay não está no .env. Rode antes: bash scripts/ligar-syncpay.sh"; exit 1; }
curl -fsS --max-time 15 "https://$DOM/api/config" >/dev/null || { echo "O site ainda não abre em https://$DOM. Rode de novo: bash scripts/instalar-vps.sh"; exit 1; }
echo "HTTPS ok."

troca() {
  NOME="$1" VALOR="$2" awk 'BEGIN{n=ENVIRON["NOME"]; v=ENVIRON["VALOR"]; f=0}
    index($0, n"=")==1 {print n"="v; f=1; next} {print}
    END{if(!f) print n"="v}' "$ENV" > "$ENV.novo"
  mv "$ENV.novo" "$ENV"; chmod 600 "$ENV"
}

echo "Cadastrando o webhook na SyncPay..."
SAIDA=$(node --env-file-if-exists=.env scripts/criar-webhook.js "https://$DOM") || { echo "$SAIDA"; exit 1; }
SEGREDO=$(printf '%s\n' "$SAIDA" | sed -n 's/^SYNCPAY_WEBHOOK_SECRET=//p' | head -1)
printf '%s\n' "$SAIDA" | grep -v '^SYNCPAY_WEBHOOK_SECRET=' | grep -iv 'copie a linha\|só aparece agora' || true
[ -n "$SEGREDO" ] || { echo "A SyncPay não devolveu o segredo do webhook."; exit 1; }

troca SYNCPAY_WEBHOOK_SECRET "$SEGREDO"
troca SYNCPAY_MODE producao
pm2 restart loja --update-env >/dev/null
sleep 2

CFG=$(curl -fsS --max-time 10 "https://$DOM/api/config" || true)
if [[ "$CFG" == *'"simulado":false'* ]]; then
  echo
  echo "================================================"
  echo " PAGAMENTOS REAIS LIGADOS em https://$DOM"
  echo " O Pix agora cobra de verdade. Faça uma compra de teste."
  echo "================================================"
else
  echo "A loja reiniciou, mas não confirmou o modo real. Veja: pm2 logs loja --lines 30"
  exit 1
fi
