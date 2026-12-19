# Floripa Pods: site próprio com Pix da SyncPay

Este é o site da loja: catálogo, carrinho, checkout com Pix (SyncPay), confirmação automática do pagamento, baixa de estoque e um painel em `/admin` para ver pedidos e ajustar estoque e preços.

## Como funciona

1. O cliente escolhe os produtos, informa os dados e o endereço em Florianópolis.
2. O servidor pede o Pix à SyncPay e mostra o QR Code e o "copia e cola".
3. Quando o cliente paga, a SyncPay avisa o site (webhook). O site confere a assinatura do aviso.
4. Com o pagamento confirmado, o pedido aparece como **Pago** no painel e o estoque baixa sozinho.

Enquanto o Pix não é pago, as unidades ficam reservadas por 30 minutos, para não vender o mesmo item duas vezes.

## O que você vai precisar

- **Uma VPS** com Ubuntu 24.04. Exemplo: Hostinger, plano KVM 1. Ela precisa ter **IP fixo**, porque a SyncPay só aceita chamadas de IPs autorizados.
- **Um domínio**, por exemplo `seudominio.com.br`, comprado no Registro.br.
- **Conta SyncPay aprovada**, com uma chave de API que tenha a permissão **Venda**.

## Passo a passo

Nos comandos abaixo, troque `SEU_IP` pelo IP da VPS e `seudominio.com.br` pelo seu domínio.

### 1. Domínio apontando para a VPS
No painel onde comprou o domínio, em DNS, crie dois registros do tipo **A**:
- `@` → `SEU_IP`
- `www` → `SEU_IP`

A mudança pode levar algumas horas para valer.

### 2. SyncPay
No painel da SyncPay, em **API**:
1. Na aba **IPs Autorizados**, cadastre `SEU_IP`.
2. Na aba **Chaves API**, crie uma chave com a permissão **Venda**. Anote o `client_id` e o `client_secret`. O secret só aparece uma vez.

### 3. Enviar o site para a VPS
No seu computador, abra o PowerShell na pasta onde está o `floripa-pods-site.zip` e rode:

```
scp floripa-pods-site.zip root@SEU_IP:/root/
```

### 4. Instalar o que o site precisa (uma vez só)
Entre na VPS (`ssh root@SEU_IP`, ou pelo terminal do navegador no painel da Hostinger) e rode:

```
apt update && apt install -y unzip nginx certbot python3-certbot-nginx
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs
npm install -g pm2
```

### 5. Configurar o site
```
cd /root && unzip floripa-pods-site.zip && cd floripa-pods-site
npm install --omit=dev
cp .env.example .env
nano .env
```

No `.env`, preencha:
- `LOJA_WHATSAPP`: o seu número;
- `ADMIN_PASSWORD`: uma senha forte para o painel;
- `SYNCPAY_CLIENT_ID` e `SYNCPAY_CLIENT_SECRET`: os dados da chave.

Deixe `SYNCPAY_MODE=simulado` por enquanto. Para salvar no nano: Ctrl+O, Enter e Ctrl+X.

### 6. Ligar o site
```
pm2 start npm --name loja -- start
pm2 save
pm2 startup
```

O `pm2` mantém o site ligado e o religa sozinho se a VPS reiniciar.

### 7. Nginx e HTTPS
Crie o arquivo de configuração com `nano /etc/nginx/sites-available/loja` e cole:

```
server {
    server_name seudominio.com.br www.seudominio.com.br;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Depois ative a configuração e gere o certificado HTTPS:

```
ln -s /etc/nginx/sites-available/loja /etc/nginx/sites-enabled/
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx
certbot --nginx -d seudominio.com.br -d www.seudominio.com.br
```

Abra `https://seudominio.com.br`: a loja já deve aparecer, ainda em modo de teste. Faça um pedido e use o botão **Simular pagamento** no painel (`https://seudominio.com.br/admin`) para ver o fluxo completo.

### 8. Ligar a SyncPay de verdade
Dentro da pasta `/root/floripa-pods-site`:

```
npm run testar-syncpay
npm run criar-webhook -- https://seudominio.com.br
```

- O primeiro comando confere se a chave e o IP estão certos.
- O segundo cadastra o webhook e mostra uma linha `SYNCPAY_WEBHOOK_SECRET=...`.

Copie essa linha para o `.env`, troque `SYNCPAY_MODE=simulado` por `SYNCPAY_MODE=producao` e reinicie:

```
pm2 restart loja
```

### 9. Teste real antes de divulgar
1. No painel, em **Estoque e preços**, coloque temporariamente R$ 1,00 no preço de um produto.
2. Compre esse produto pelo site e pague o Pix (R$ 1,00 + R$ 10,00 de entrega).
3. Confira se a tela muda sozinha para "Pagamento aprovado", se o pedido aparece como **Pago** no painel e se o estoque baixou 1.
4. Volte o preço ao normal e reembolse o teste pelo painel da SyncPay.

Só depois disso desative a loja antiga.

## Dia a dia

- **Pedidos:** `https://seudominio.com.br/admin`, aba **Pedidos**. Mude a entrega para "Saiu para entrega" e "Entregue". O telefone do cliente abre o WhatsApp.
- **Estoque, preços e produtos fora de venda:** aba **Estoque e preços**. Clique fora do campo para salvar.
- **Mudar a taxa de entrega ou o aviso do topo:** edite o `.env` (`TAXA_ENTREGA`, `LOJA_AVISO_TITULO`, `LOJA_AVISO`; deixe `LOJA_AVISO=` vazio para esconder o aviso) e rode `pm2 restart loja`.
- **Ver erros:** `pm2 logs loja`.
- **Backup:** copie de vez em quando a pasta `data/`. Os produtos estão em `data/products.json` e os pedidos em `data/orders.json`.

## Para quem for mexer no código

- Testes: `npm test`.
- Rodar no próprio computador: `npm start` e abrir `http://localhost:3000`. Sem `.env`, o site roda em modo simulado.
- Produtos novos: acrescente em `data/products.json`, com a foto em `public/img/produtos/`.
