#!/usr/bin/env bash
# Troca a senha do painel /admin (usuário: admin). Rode como root na VPS:
#   bash /opt/loja/scripts/trocar-senha-painel.sh
set -euo pipefail
ENV=/opt/loja/.env
[ -f "$ENV" ] || { echo "Não achei $ENV."; exit 1; }
while true; do
  read -r -p "Digite a nova senha do painel (8 ou mais letras, números ou @ ! . _ -): " SENHA
  SENHA=$(printf '%s' "$SENHA" | sed 's/\x1b\[20[01]~//g; s/\^\[\[20[01]~//g' | tr -d '[:space:]')
  [[ "$SENHA" =~ ^[A-Za-z0-9@!._-]{8,}$ ]] && break
  echo "Senha inválida: use 8 ou mais caracteres, só letras, números ou @ ! . _ -"
done
NOME=ADMIN_PASSWORD VALOR="$SENHA" awk 'BEGIN{n=ENVIRON["NOME"]; v=ENVIRON["VALOR"]; f=0}
  index($0, n"=")==1 {print n"="v; f=1; next} {print}
  END{if(!f) print n"="v}' "$ENV" > "$ENV.novo"
mv "$ENV.novo" "$ENV"; chmod 600 "$ENV"
pm2 restart loja --update-env >/dev/null
clear 2>/dev/null || true
echo "Senha do painel trocada."
echo "Entre em /admin com o usuário: admin  e a senha que você acabou de criar."
