#!/usr/bin/env bash
# Troca o Pix do site para a FlevoPay. Rode como root na VPS:
#   bash /opt/loja/scripts/ligar-flevopay.sh
# A chave fica só no /opt/loja/.env (permissão 600). Para voltar para a SyncPay:
#   bash /opt/loja/scripts/ligar-flevopay.sh --voltar-syncpay
set -euo pipefail
ENV=/opt/loja/.env
[ -f "$ENV" ] || { echo "Não achei $ENV. Rode primeiro o instalador."; exit 1; }
cd /opt/loja

troca() { # troca (ou acrescenta) a linha NOME=valor no .env, sem mexer no resto
  NOME="$1" VALOR="$2" awk 'BEGIN{n=ENVIRON["NOME"]; v=ENVIRON["VALOR"]; f=0}
    index($0, n"=")==1 {print n"="v; f=1; next} {print}
    END{if(!f) print n"="v}' "$ENV" > "$ENV.novo"
  mv "$ENV.novo" "$ENV"
  chmod 600 "$ENV"
}
reinicia() {
  pm2 restart loja --update-env >/dev/null
  sleep 2
  DOM=$(grep -m1 -oE 'server_name[^;]+' /etc/nginx/sites-enabled/loja 2>/dev/null | awk '{print $2}' || true)
  curl -fsS "https://${DOM:-floripapodss.com}/api/config" | grep -oE '"gateway":"[^"]*"|"simulado":(true|false)' | tr '\n' ' '; echo
}

if [ "${1:-}" = "--voltar-syncpay" ]; then
  troca PAGAMENTO_GATEWAY syncpay
  reinicia
  echo "Pronto: o Pix voltou para a SyncPay."
  exit 0
fi

read -r -p "Cole a Chave Secreta (Secret Key) da FlevoPay e aperte Enter: " CHAVE
CHAVE=$(printf '%s' "$CHAVE" | sed 's/\x1b\[20[01]~//g; s/\^\[\[20[01]~//g' | tr -cd '[:graph:]')
[ -n "$CHAVE" ] || { echo "Chave vazia. Rode de novo."; exit 1; }
clear 2>/dev/null || true
echo "Recebi uma chave com ${#CHAVE} caracteres. (A tela foi limpa para ela não ficar à mostra.)"

troca FLEVOPAY_API_KEY "$CHAVE"
grep -q '^FLEVOPAY_WEBHOOK_TOKEN=.' "$ENV" || troca FLEVOPAY_WEBHOOK_TOKEN "$(openssl rand -hex 24)"

echo "Testando a chave com a FlevoPay..."
if ! FLEVOPAY_MODE=producao npm run -s testar-flevopay; then
  echo "A FlevoPay recusou a chave. Confira e rode de novo. O site continua na SyncPay."
  exit 1
fi

troca FLEVOPAY_MODE producao
troca PAGAMENTO_GATEWAY flevopay
echo
echo "Ligando a FlevoPay no site..."
reinicia

DOM=$(grep -m1 -oE 'server_name[^;]+' /etc/nginx/sites-enabled/loja 2>/dev/null | awk '{print $2}' || true)
TOKEN=$(grep -m1 '^FLEVOPAY_WEBHOOK_TOKEN=' "$ENV" | cut -d= -f2-)
echo
echo "=============================================================="
echo " PIX AGORA PELA FLEVOPAY"
echo " Último passo: no painel da FlevoPay, em 'Webhooks & Integrações',"
echo " cadastre esta URL (marque approved, refunded e chargeback):"
echo
echo "   https://${DOM:-floripapodss.com}/webhook/flevopay?token=${TOKEN}"
echo
echo " Não mostre essa URL para ninguém: o token nela é a senha do aviso."
echo "=============================================================="
