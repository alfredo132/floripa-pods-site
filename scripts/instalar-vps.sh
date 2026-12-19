#!/usr/bin/env bash
# Instala (ou reinstala) a loja numa VPS Ubuntu 24.04 limpa. Rode como root:
#   bash /opt/loja/scripts/instalar-vps.sh
# Pode rodar de novo quantas vezes quiser: ele não apaga pedidos, estoque nem o .env.
set -euo pipefail

LOJA_DIR=/opt/loja
DADOS_DIR=/var/lib/loja

[ "$(id -u)" = 0 ] || { echo "Rode como root."; exit 1; }
cd "$LOJA_DIR"

echo
echo "=== Instalação da loja Floripa Pods ==="
read -rp "Domínio da loja (ex.: floripapods.com.br). Se ainda não tiver, só aperte Enter: " DOMINIO
DOMINIO=$(printf '%s' "${DOMINIO:-}" | sed 's/\x1b\[20[01]~//g; s/\^\[\[20[01]~//g' | tr -cd '[:graph:]' | tr 'A-Z' 'a-z' | sed -E 's#^https?://##; s#^www\.##; s#/.*$##')

echo
echo "--> Instalando programas (Node.js 22, Nginx, firewall, certificado HTTPS)..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y ca-certificates curl git nginx ufw certbot python3-certbot-nginx
if [[ "$(node -v 2>/dev/null || true)" != v22* ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
command -v pm2 >/dev/null || npm install -g pm2

echo
echo "--> Instalando a loja..."
npm ci --omit=dev

# Dados (estoque, preços e pedidos) ficam fora da pasta do código, para as atualizações não mexerem neles.
mkdir -p "$DADOS_DIR"
[ -f "$DADOS_DIR/products.json" ] || cp data/products.json "$DADOS_DIR/products.json"

if [ ! -f .env ]; then
  echo
  while true; do
    read -rsp "Crie a senha do painel /admin (8 ou mais letras, números ou @ ! . _ -): " SENHA; echo
    [[ "$SENHA" =~ ^[A-Za-z0-9@!._-]{8,}$ ]] && break
    echo "Senha fora do padrão, tente de novo."
  done
  grep -v '^ADMIN_PASSWORD=' .env.example > .env
  printf 'ADMIN_PASSWORD=%s\nDATA_DIR=%s\n' "$SENHA" "$DADOS_DIR" >> .env
  chmod 600 .env
  echo "Arquivo .env criado (pagamentos em modo de teste por enquanto)."
else
  grep -q '^DATA_DIR=' .env || echo "DATA_DIR=$DADOS_DIR" >> .env
  echo "Arquivo .env já existia: mantido como está."
fi

echo
echo "--> Ligando a loja (ela volta sozinha se a VPS reiniciar)..."
if pm2 describe loja >/dev/null 2>&1; then
  pm2 restart loja --update-env
else
  pm2 start npm --name loja --cwd "$LOJA_DIR" -- start
fi
pm2 save
pm2 startup systemd -u root --hp /root >/dev/null || echo "Aviso: não consegui configurar o início automático do pm2."

echo
echo "--> Configurando o Nginx..."
NOMES="_"
[ -n "$DOMINIO" ] && NOMES="$DOMINIO www.$DOMINIO"
IPV6=""
[ -f /proc/net/if_inet6 ] && IPV6="listen [::]:80 default_server;"
cat > /etc/nginx/sites-available/loja <<NGINX
server {
    listen 80 default_server;
    $IPV6
    server_name $NOMES;
    client_max_body_size 2m;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host \$host;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
NGINX
ln -sf /etc/nginx/sites-available/loja /etc/nginx/sites-enabled/loja
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl enable nginx >/dev/null 2>&1 || true
systemctl reload nginx || systemctl restart nginx

{ ufw allow OpenSSH && ufw allow 'Nginx Full' && ufw --force enable; } >/dev/null || echo "Aviso: não consegui ligar o firewall (ufw). A loja funciona mesmo assim."

IP=$(curl -fsS -4 --max-time 10 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')

HTTPS=nao
if [ -n "$DOMINIO" ]; then
  DNS=$(getent ahostsv4 "$DOMINIO" | awk '{print $1; exit}' || true)
  if [ "$DNS" = "$IP" ]; then
    echo
    echo "--> Ativando HTTPS (cadeado) para $DOMINIO..."
    DOMS=(-d "$DOMINIO")
    [ "$(getent ahostsv4 "www.$DOMINIO" | awk '{print $1; exit}' || true)" = "$IP" ] && DOMS+=(-d "www.$DOMINIO")
    certbot --nginx "${DOMS[@]}" --non-interactive --agree-tos --register-unsafely-without-email --redirect && HTTPS=sim
  else
    echo
    echo "AVISO: o domínio $DOMINIO ainda não aponta para esta VPS ($IP)."
    echo "       Configure o DNS e rode este script de novo para ativar o HTTPS."
  fi
fi

sleep 2
curl -fsS -o /dev/null http://127.0.0.1:3000/api/config && OK=sim || OK=nao

echo
echo "================================================"
if [ "$OK" = sim ]; then echo " Loja funcionando!"; else echo " ATENÇÃO: a loja não respondeu. Rode: pm2 logs loja"; fi
echo " IP desta VPS (cadastre em IPs Autorizados na SyncPay): $IP"
if [ "$HTTPS" = sim ]; then
  echo " Site:   https://$DOMINIO"
  echo " Painel: https://$DOMINIO/admin   (usuário: admin)"
else
  echo " Site:   http://$IP"
  echo " Painel: http://$IP/admin   (usuário: admin)"
fi
echo " Pagamentos: modo de teste até ligar a SyncPay de verdade."
echo "================================================"
