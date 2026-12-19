#!/usr/bin/env bash
# Cria uma senha nova para o painel /admin (usuário: admin) e mostra na tela. Rode como root na VPS:
#   bash /opt/loja/scripts/trocar-senha-painel.sh
# Para escolher a senha você mesmo: bash /opt/loja/scripts/trocar-senha-painel.sh --escolher
set -euo pipefail
ENV=/opt/loja/.env
[ -f "$ENV" ] || { echo "Não achei $ENV."; exit 1; }
# Sem argumento: cria uma senha automática e mostra na tela.
SENHA="Floripa$(printf '%06d' $(( (RANDOM << 15 | RANDOM) % 1000000 )))"
if [ "${1:-}" = "--escolher" ]; then
while true; do
  read -r -p "Digite a nova senha do painel (8 ou mais letras, números ou @ ! . _ -): " SENHA
  SENHA=$(printf '%s' "$SENHA" | sed 's/\x1b\[20[01]~//g; s/\^\[\[20[01]~//g' | tr -d '[:space:]')
  [[ "$SENHA" =~ ^[A-Za-z0-9@!._-]{8,}$ ]] && break
  echo "Senha inválida: use 8 ou mais caracteres, só letras, números ou @ ! . _ -"
done
fi
NOME=ADMIN_PASSWORD VALOR="$SENHA" awk 'BEGIN{n=ENVIRON["NOME"]; v=ENVIRON["VALOR"]; f=0}
  index($0, n"=")==1 {print n"="v; f=1; next} {print}
  END{if(!f) print n"="v}' "$ENV" > "$ENV.novo"
mv "$ENV.novo" "$ENV"; chmod 600 "$ENV"
NOME=ADMIN_USER VALOR=admin awk 'BEGIN{n=ENVIRON["NOME"]; v=ENVIRON["VALOR"]; f=0}
  index($0, n"=")==1 {print n"="v; f=1; next} {print}
  END{if(!f) print n"="v}' "$ENV" > "$ENV.novo"
mv "$ENV.novo" "$ENV"; chmod 600 "$ENV"
pm2 restart loja --update-env >/dev/null
DOM=$(awk '/server_name/ {for (i=2;i<=NF;i++) {gsub(";","",$i); if ($i!="_" && $i !~ /^www\./) {print $i; exit}}}' /etc/nginx/sites-available/loja 2>/dev/null || true)
echo
echo "================================================"
echo " LOGIN DO PAINEL"
echo " Endereço: https://${DOM:-IP-DA-VPS}/admin"
echo " Usuário:  admin"
echo " Senha:    $SENHA"
echo "================================================"
echo "Anote a senha (letras maiúsculas e minúsculas fazem diferença)."
