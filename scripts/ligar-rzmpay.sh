#!/usr/bin/env bash
# Troca o Pix do site para a RzmPay. Rode como root na VPS:
#   bash /opt/loja/scripts/ligar-rzmpay.sh
# O token fica só no /opt/loja/.env (permissão 600).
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
limpa() { printf '%s' "$1" | sed 's/\x1b\[20[01]~//g; s/\^\[\[20[01]~//g' | tr -cd '[:graph:]'; }

read -r -p "Cole o Client ID da RzmPay e aperte Enter: " CID
CID=$(limpa "$CID")
read -r -p "Cole o token da RzmPay (começa com nxp_) e aperte Enter: " TOK
TOK=$(limpa "$TOK")
clear 2>/dev/null || true
[ -n "$TOK" ] || { echo "Token vazio. Rode de novo."; exit 1; }
echo "Recebi o Client ID e um token com ${#TOK} caracteres. (A tela foi limpa para ele não ficar à mostra.)"

troca RZMPAY_CLIENT_ID "$CID"
troca RZMPAY_TOKEN "$TOK"

echo "Testando com a RzmPay..."
if ! RZMPAY_MODE=producao npm run -s testar-rzmpay; then
  echo "A RzmPay recusou. Confira e rode de novo. O site continua como estava."
  exit 1
fi

troca RZMPAY_MODE producao
troca PAGAMENTO_GATEWAY rzmpay
pm2 restart loja --update-env >/dev/null
sleep 2
DOM=$(grep -m1 -oE 'server_name[^;]+' /etc/nginx/sites-enabled/loja 2>/dev/null | awk '{print $2}' || true)
curl -fsS "https://${DOM:-floripapodss.com}/api/config" | grep -oE '"gateway":"[^"]*"|"simulado":(true|false)' | tr '\n' ' '; echo
echo
echo "=============================================================="
echo " PIX AGORA PELA RZMPAY"
echo " Confira se a URL de Webhook da credencial, no painel da RzmPay, é:"
echo
echo "   https://${DOM:-floripapodss.com}/webhook/rzmpay"
echo
echo " Depois avise o Claude para religar o Pix no site."
echo "=============================================================="
