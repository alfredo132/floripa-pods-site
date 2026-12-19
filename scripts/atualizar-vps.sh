#!/usr/bin/env bash
# Baixa a versão mais nova do site do GitHub e reinicia a loja. Rode como root na VPS:
#   bash /opt/loja/scripts/atualizar-vps.sh
# Estoque, preços e pedidos ficam em /var/lib/loja e não são alterados.
set -euo pipefail
cd /opt/loja
git pull --ff-only
npm ci --omit=dev
pm2 restart loja --update-env
echo "Site atualizado."
