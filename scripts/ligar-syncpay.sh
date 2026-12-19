#!/usr/bin/env bash
# Guarda a chave da SyncPay no .env da VPS e testa se ela funciona.
# Rode como root na VPS:  bash /opt/loja/scripts/ligar-syncpay.sh
# A chave fica só no arquivo /opt/loja/.env (permissão 600). Nada é enviado para outro lugar.
set -euo pipefail
ENV=/opt/loja/.env
[ -f "$ENV" ] || { echo "Não achei $ENV. Rode primeiro o instalador."; exit 1; }

read -r -p "Cole o client_id da SyncPay e aperte Enter: " CID
read -r -p "Cole o client_secret e aperte Enter: " CSEC
# Limpa espaços e os códigos que alguns terminais do navegador colam junto (ex.: ^[[200~)
limpa() { printf '%s' "$1" | sed 's/\x1b\[20[01]~//g; s/\^\[\[20[01]~//g' | tr -cd '[:graph:]'; }
CID=$(limpa "$CID")
CSEC=$(limpa "$CSEC")
[ -n "$CID" ] && [ -n "$CSEC" ] || { echo "client_id ou client_secret vazio. Rode de novo."; exit 1; }
clear 2>/dev/null || true
echo "Recebi: client_id com ${#CID} caracteres e client_secret com ${#CSEC} caracteres."
echo "(A tela foi limpa para a chave não ficar à mostra.)"

troca() { # troca (ou acrescenta) a linha NOME=valor no .env, sem mexer no resto
  NOME="$1" VALOR="$2" awk 'BEGIN{n=ENVIRON["NOME"]; v=ENVIRON["VALOR"]; f=0}
    index($0, n"=")==1 {print n"="v; f=1; next} {print}
    END{if(!f) print n"="v}' "$ENV" > "$ENV.novo"
  mv "$ENV.novo" "$ENV"
}
troca SYNCPAY_CLIENT_ID "$CID"
troca SYNCPAY_CLIENT_SECRET "$CSEC"
chmod 600 "$ENV"

echo
echo "Chave guardada. Testando com a SyncPay..."
cd /opt/loja
if npm run -s testar-syncpay; then
  echo
  echo "Tudo certo! A loja continua em modo de teste até ligarmos o domínio e o webhook."
else
  echo
  echo "A SyncPay recusou. Confira se copiou o client_id e o client_secret certos e rode de novo."
  exit 1
fi
