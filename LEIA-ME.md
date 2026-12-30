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

### 3. Instalar a loja na VPS (um comando só)
No painel da Hostinger, abra o **Terminal do navegador** da VPS e cole este comando inteiro:

```bash
apt-get update && apt-get install -y gh git && gh auth login -h github.com -p https -w && gh repo clone alfredo132/floripa-pods-site /opt/loja && gh auth setup-git && bash /opt/loja/scripts/instalar-vps.sh
```

Durante a instalação:
1. Aparece um **código de 8 letras**. Abra `github.com/login/device` no celular, entre na sua conta do GitHub e digite o código. Isso deixa a VPS baixar o site, que é privado.
2. Ele pergunta o **domínio**. Digite (ex.: `floripapods.com.br`) ou só aperte Enter se ainda não tiver.
3. Ele pede uma **senha para o painel** `/admin` (mínimo 8 caracteres: letras, números e `@ ! . _ -`). Anote.

O instalador faz o resto sozinho: Node 22, Nginx, firewall, pm2 (a loja volta sozinha se a VPS reiniciar) e, se o domínio já apontar para a VPS, o HTTPS (cadeado). No fim ele mostra o **IP**, o link do site e o do painel.

A loja começa em **modo de teste** (o Pix não cobra de verdade). Faça um pedido e use **Simular pagamento** no painel para ver o fluxo completo.

Se o domínio só passar a apontar para a VPS depois, rode de novo `bash /opt/loja/scripts/instalar-vps.sh` para ligar o HTTPS. Rodar de novo é seguro: não apaga estoque, pedidos nem a senha.

### 4. Ligar a SyncPay de verdade
Primeiro coloque a chave no arquivo de configuração (só você digita, nunca mande em chat):

```bash
nano /opt/loja/.env
```

Preencha `SYNCPAY_CLIENT_ID=` e `SYNCPAY_CLIENT_SECRET=`, salve com Ctrl+O, Enter, e saia com Ctrl+X. Depois, dentro da pasta `/opt/loja`:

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

### 5. Teste real antes de divulgar
1. No painel, em **Estoque e preços**, coloque temporariamente R$ 1,00 no preço de um produto.
2. Compre esse produto pelo site e pague o Pix (R$ 1,00 + R$ 10,00 de entrega).
3. Confira se a tela muda sozinha para "Pagamento aprovado", se o pedido aparece como **Pago** no painel e se o estoque baixou 1.
4. Volte o preço ao normal e reembolse o teste pelo painel da SyncPay.

Só depois disso desative a loja antiga.

## Dia a dia

- **Pedidos:** `https://seudominio.com.br/admin`, aba **Pedidos**. Mude a entrega para "Saiu para entrega" e "Entregue". Clique no telefone do cliente para ligar.
- **Estoque, preços e produtos fora de venda:** aba **Estoque e preços**. Clique fora do campo para salvar.
- **Mudar as taxas ou o aviso do topo:** edite o `/opt/loja/.env` (`TAXA_PIX` = entrega no Pix, 0 é grátis; `TAXA_CARTAO` = taxa do cartão na entrega; `LOJA_OFERTA_TITULO`, `LOJA_OFERTA`; deixe `LOJA_OFERTA=` vazio para esconder a faixa; `BRINDE_MINIMO=0` desliga a oferta de brinde; 1 = compre 1 leve outro; 2 = leve 2 ganhe 1) e rode `pm2 restart loja`.
- **Ver erros:** `pm2 logs loja`.
- **Backup:** copie de vez em quando a pasta `/var/lib/loja` da VPS. Os produtos estão em `products.json` e os pedidos em `orders.json`.
- **Atualizar o site depois de mudanças no GitHub:** `bash /opt/loja/scripts/atualizar-vps.sh`. Ou ligue uma vez a atualização automática (`bash /opt/loja/scripts/atualizacao-automatica.sh`): a VPS confere o GitHub a cada 5 minutos e se atualiza sozinha. Histórico em `/var/log/loja-atualizar.log`.

## Para quem for mexer no código

- Testes: `npm test`.
- Rodar no próprio computador: `npm start` e abrir `http://localhost:3000`. Sem `.env`, o site roda em modo simulado.
- Produtos novos: acrescente em `data/products.json`, com a foto em `public/img/produtos/`.

## Trocar o Pix para a FlevoPay
1. Pegue a **Chave Secreta** no painel da FlevoPay (Configurações e API).
2. Na VPS, rode `bash /opt/loja/scripts/ligar-flevopay.sh` e cole a chave. O script testa a chave, liga a FlevoPay e mostra a URL do webhook.
3. Cadastre essa URL no painel da FlevoPay em "Webhooks & Integrações" (eventos approved, refunded, chargeback).
4. Para voltar para a SyncPay: `bash /opt/loja/scripts/ligar-flevopay.sh --voltar-syncpay`.

A FlevoPay não assina os webhooks: o site protege com um token secreto na URL e, ao receber um aviso, confirma o status e o valor consultando a API da FlevoPay antes de marcar o pedido como pago.

## Trocar o Pix para a RzmPay
1. No painel da RzmPay, em **Credenciais da API**, crie uma credencial com as permissões **Gerar cobrança**, **Consultar transações** e **Consultar saldo** (não marque saque) e a URL de Webhook `https://SEU_DOMINIO/webhook/rzmpay`. Copie o Client ID e o token (aparece uma vez só).
2. Na VPS: `bash /opt/loja/scripts/ligar-rzmpay.sh` e cole os dois.
3. Limite da RzmPay: R$ 300,00 por Pix. Pedidos maiores são recusados com aviso para dividir.

Os webhooks da RzmPay são assinados com HMAC-SHA256 (header X-Webhook-Signature, chave = token da credencial) e o valor pago é conferido com o total do pedido.
