# Segurança

## O que entrou nesta PR
- **CSP + HSTS** em todas as respostas (`server.js`), liberando o Google Tag Manager
  (`www.googletagmanager.com` / `www.google-analytics.com`).
- **Trava do `/admin`**: 10 tentativas erradas em 10 minutos bloqueiam o IP por alguns
  minutos (resposta 429). O checkout já tinha limite por IP.
- **`scripts/seguranca-vps.sh`**: fail2ban, `unattended-upgrades`, ufw (22/80/443) e
  backup diário de `/var/lib/loja` para `/var/backups/loja` (7 dias).

## Na VPS (uma vez, como root)
```bash
cd /opt/loja && sudo bash scripts/seguranca-vps.sh
```

## SSH por chave (não feche a porta até testar)
1. No seu computador: `ssh-keygen -t ed25519 -f ~/.ssh/floripa`
2. `ssh-copy-id -i ~/.ssh/floripa.pub root@189.12.84.133`
3. Entre por chave, teste, e só então `PasswordAuthentication no` em `/etc/ssh/sshd_config`
   e `systemctl restart sshd`.

## Conferir
```bash
curl -sI https://floripapodss.com/ | grep -iE 'content-security|strict-transport'
systemctl status fail2ban unattended-upgrades
ls -lh /var/backups/loja
```
