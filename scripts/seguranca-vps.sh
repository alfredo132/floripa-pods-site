#!/usr/bin/env bash
# Seguranca da VPS (Ubuntu 24.04, Hostinger) - rode como root, uma vez:
#   sudo bash scripts/seguranca-vps.sh
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y fail2ban unattended-upgrades
# Atualizacoes de seguranca automaticas
dpkg-reconfigure -f noninteractive unattended-upgrades || true
systemctl enable --now unattended-upgrades || true
# fail2ban (SSH)
systemctl enable --now fail2ban || true
# Firewall: so SSH/HTTP/HTTPS (ja estava assim; reforca)
ufw --force enable || true
ufw allow 22/tcp || true
ufw allow 80/tcp || true
ufw allow 443/tcp || true
ufw default deny incoming || true
# Backup diario de /var/lib/loja -> /var/backups/loja (rotacao de 7 dias)
mkdir -p /var/backups/loja
cat > /usr/local/bin/backup-loja.sh <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
mkdir -p /var/backups/loja
tar -czf "/var/backups/loja/loja-$(date +%F-%H%M).tar.gz" -C /var/lib loja 2>/dev/null || true
find /var/backups/loja -name 'loja-*.tar.gz' -mtime +7 -delete
EOF
chmod +x /usr/local/bin/backup-loja.sh
(crontab -l 2>/dev/null | grep -v backup-loja.sh; echo '30 3 * * * /usr/local/bin/backup-loja.sh') | crontab -
echo
echo "Pronto. Proximo passo (faca com calma, testando antes de fechar a porta):"
echo "  1) No seu computador: ssh-keygen -t ed25519 -f ~/.ssh/floripa"
echo "  2) Copie a chave publica: ssh-copy-id -i ~/.ssh/floripa.pub root@189.12.84.133"
echo "  3) Entre por chave e so DEPOIS desabilite o login por senha em /etc/ssh/sshd_config:"
echo "     PasswordAuthentication no  (e deixe PermitRootLogin sem senha / use um usuario comum)"
echo "  4) Reinicie: systemctl restart sshd && systemctl status fail2ban"
echo "Restaurar backup: tar -xzf /var/backups/loja/loja-AAAA-MM-DD-HHMM.tar.gz -C /var/lib"
