#!/usr/bin/env bash
# Liga a atualização automática: a cada 5 minutos a VPS confere o GitHub e,
# se tiver versão nova do site, atualiza e reinicia a loja sozinha.
# Rode uma vez como root na VPS:
#   bash /opt/loja/scripts/atualizacao-automatica.sh
# Para desligar: rm /etc/cron.d/loja-atualizar
set -euo pipefail

cat > /usr/local/bin/loja-checar-atualizacao <<'SCRIPT'
#!/usr/bin/env bash
set -euo pipefail
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin HOME=/root
cd /opt/loja
exec 9>/run/loja-atualizar.lock
flock -n 9 || exit 0
git fetch -q origin main
if [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ]; then
  echo "$(date '+%F %T') versão nova encontrada, atualizando..."
  bash /opt/loja/scripts/atualizar-vps.sh
fi
SCRIPT
chmod +x /usr/local/bin/loja-checar-atualizacao

cat > /etc/cron.d/loja-atualizar <<'CRON'
*/5 * * * * root /usr/local/bin/loja-checar-atualizacao >> /var/log/loja-atualizar.log 2>&1
CRON
chmod 644 /etc/cron.d/loja-atualizar

/usr/local/bin/loja-checar-atualizacao
echo
echo "Atualização automática ligada: a VPS confere o GitHub a cada 5 minutos."
echo "Histórico: tail /var/log/loja-atualizar.log"
