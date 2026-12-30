# Contexto para uma nova sessão: site da Floripa Pods

Cole este arquivo (ou o ZIP do site inteiro) no início de uma nova conversa com o Claude para continuar de onde paramos.

## Quem e o quê
- Loja: **Floripa Pods** (Florianópolis). A loja é do usuário e hoje está na Kyte (`floripapodss.kyte.site`).
- Objetivo: sair da Kyte e ter um **site próprio**, no **domínio próprio**, hospedado numa **VPS**, com pagamento **Pix pela SyncPay**.
- O usuário confirmou que a SyncPay aceita a categoria de produto da loja.
- Comunicação: português do Brasil, linguagem simples. O usuário não é programador: passos curtos e comandos para copiar e colar.

## Estado atual (pronto e testado)
O site está no ZIP `floripa-pods-site.zip`:
- **Node.js 22.9+**, uma única dependência (`qrcode`). Os dados ficam em arquivos JSON na pasta `data/`.
- **Loja** (`public/index.html`, `app.js`, `styles.css`) em **modo claro**, com o verde da marca nos botões:
  - faixa "ENTREGADORES PRÓPRIOS";
  - texto "Entrega no mesmo dia em toda Florianópolis";
  - aviso de férias (configurável no `.env`);
  - filtro por marca, carrinho e confirmação de 18 anos.
- **Checkout**: nome, CPF (com validação), telefone, e-mail, endereço em Florianópolis e taxa de entrega de **R$ 10**.
- **Pix SyncPay** (`lib/syncpay.js`):
  - token em `POST /api/partner/v1/auth-token` (client_id e client_secret, dura 1 hora e fica em cache);
  - cobrança em `POST /api/partner/v1/cash-in`, que devolve `pix_code` e `identifier`;
  - QR Code gerado pelo próprio site;
  - webhook assinado (evento `transaction`, header `X-SyncPay-Signature` com HMAC-SHA256 de `{t}.{corpo}`);
  - consulta de contingência em `GET /api/partner/v2/transactions/{id}`, no máximo 4 vezes.
- **Estoque**: baixa uma única vez, quando o status chega a `completed`. Pedidos aguardando Pix reservam as unidades por 30 minutos.
- **Painel `/admin`** (com usuário e senha): pedidos, status de entrega, estoque, preços e produto à venda ou não. No modo simulado, tem um botão "Simular pagamento".
- **Modos**: `SYNCPAY_MODE=simulado` para testes ou `producao` para cobranças reais.
- **Testes**: `npm test` roda 9 testes, todos passando.
- Documentação da SyncPay: https://docs.syncpayments.com.br/llms.txt

## Catálogo (213 produtos, em data/products.json)

Importado das páginas de categoria da loja antiga (exportadas pelo usuário), com nome, preço "de", preço "por", estoque e foto de cada produto:
ELFBAR 40, IGNITE 50 (inclui os 2 da categoria "Outros"), OXBAR 21, BLVK 4, LIFEPOD 13, BLACKSHEEP 4, LOST MARY 5, BLVK LIQUIDO 18, IGNITE LIQUIDOS 7,
MR FREEZE LIQUIDOS 10, ZOMO LIQUIDOS 10, RECARREGÁVEIS 6, SMOKE SPACEMAN 1, DINNER LADY 14, DOJO 10.

O menu de categorias (public/app.js, CATEGORIAS) mostra só as que têm produto à venda.
Contato no site: telefone (48) 99871-4815, Instagram @floripaapods, floripapods@gmail.com. A loja não usa mais WhatsApp.

## Decisões importantes
- **VPS em vez de Vercel/Netlify:** a SyncPay só aceita chamadas de **IPs autorizados**, e plataformas serverless trocam de IP.
- A chave da SyncPay **nunca** vai para o chat nem para o navegador. Ela fica só no `.env` da VPS.
- O site exportado da Kyte (pelo Vetrix) **não** foi usado, porque dependia do carrinho e dos links da Kyte. O site foi refeito do zero com o mesmo visual.

## Situação atual (no ar)
- Preços em 30/12: todos com 20% sobre o preço cheio, terminando em ,90 (ajuste único em lib/ajustes.js, aplicado na VPS ao reiniciar; marca em DATA_DIR/ajustes-aplicados.json). Para um novo ajuste em massa, acrescentar outro item em AJUSTES com nome novo.
- Oferta trocada em 30/12 para "Compre 1 e leve outro de GRAÇA" (BRINDE_MINIMO padrão 1, 1 brinde por pedido, até 31/12 23:59).
- RzmPay integrada (lib/rzmpay.js, docs https://docs.rzmpay.com, API https://api.rzmpay.com/api/v1, webhook /webhook/rzmpay assinado HMAC). Ligar na VPS: scripts/ligar-rzmpay.sh. Máx R$ 300 por Pix. Depois de ligar, apagar PIX-DESLIGADO para o Pix aparecer.
- CARTÃO NA ENTREGA DESLIGADO desde 28/12 a pedido do dono (arquivo CARTAO-DESLIGADO na raiz). Com Pix e cartão desligados, o site não aceita pedidos ("Pagamentos em manutenção"). Para religar: apagar o arquivo, commit e push. Quando o Pix voltar, manter o cartão desligado (o dono quer cartão só pelo site; FlevoPay não tem cartão).
- Pix RELIGADO em 29/12 pela RzmPay (PAGAMENTO_GATEWAY=rzmpay na VPS, credencial testada com GET /balance). Cartão na entrega continua desligado (CARTAO-DESLIGADO).
- Gateway de Pix escolhido por PAGAMENTO_GATEWAY no .env (syncpay ou flevopay). Integração FlevoPay em lib/flevopay.js (API https://pagamento-processador.org.ua, docs https://app.flevopag.com/documentation). Ligar na VPS: scripts/ligar-flevopay.sh. Webhook /webhook/flevopay?token=... sem HMAC: o status sempre é confirmado por consulta à API (valor conferido).
- PRÓXIMO PASSO (dono pediu para retomar depois): divulgação. Google Ads/Meta Ads de vape NÃO (proibido pela RDC 855/2024 e pelas políticas; dono já foi avisado, não ajudar a disfarçar anúncio). Opções legítimas oferecidas: SEO (páginas por marca/bairro), textos para Instagram, cupom de indicação.
- Atualização automática instalada na VPS em 19/12/2026 (cron /etc/cron.d/loja-atualizar, a cada 5 min; log em /var/log/loja-atualizar.log). Antes disso ela não estava instalada.
- Google Search Console: verificado (arquivo public/googlef887617430e28ef0.html, NÃO apagar), sitemap.xml enviado e indexação pedida em 19/12/2026.
- Site no ar em **https://floripapodss.com** (domínio .com na Hostinger, privacidade WHOIS). VPS Hostinger KVM 2, Campinas, Ubuntu 24.04, IP **189.12.84.133**.
- Código em `/opt/loja`, dados em `/var/lib/loja`, `.env` em `/opt/loja/.env` (só na VPS). Atualização automática a cada 5 min a partir da `main` (cron `/etc/cron.d/loja-atualizar`).
- SyncPay: chave guardada, webhook cadastrado, **SYNCPAY_MODE=producao** (pagamentos reais ligados).
- Checkout: **Pix** (entrega grátis, `TAXA_PIX=0`) ou **Cartão na entrega** (taxa `TAXA_CARTAO=10`, pedido entra como `na_entrega` e baixa estoque na hora).
- Painel: https://floripapodss.com/admin, usuário `admin`. Nova senha: `bash /opt/loja/scripts/trocar-senha-painel.sh`.
- Scripts na VPS: `instalar-vps.sh`, `atualizar-vps.sh`, `atualizacao-automatica.sh`, `ligar-syncpay.sh`, `ligar-pagamentos-reais.sh`, `trocar-senha-painel.sh`.
- O console web da Hostinger cola `^[[200~` junto: peça para o usuário **digitar** os comandos, um por vez.
- Pendente: nome do recebedor do Pix no banco, para pôr em `pix_recebedor` (server.js, `LOJA_PIX_RECEBEDOR`).

## ⚠️ Pedido permanente do dono: "desative o site de Floripa"
Quando o usuário disser **"desative o site de Floripa"** (ou parecido), ele quer o site **fora do ar** para os clientes.
- Como fazer: criar o arquivo vazio `SITE-DESATIVADO` na raiz do repositório, commitar e dar push na `main`.
  A VPS tem atualização automática (cron a cada 5 min, `scripts/atualizacao-automatica.sh`), então em até 5 minutos todas as páginas passam a mostrar "Site fora do ar" (HTTP 503).
  O painel `/admin` e o webhook da SyncPay continuam funcionando (pedidos já pagos ainda são confirmados).
- Para reativar: apagar o arquivo `SITE-DESATIVADO`, commitar e dar push.
- Desligar ou cancelar a VPS (Hostinger) e o domínio só o próprio usuário pode fazer, no painel deles. Lembrar disso se ele quiser parar de pagar.
 (detalhados em LEIA-ME.md)
1. Contratar a VPS (ex.: Hostinger KVM 1, Ubuntu 24.04) e o domínio (Registro.br).
2. Apontar o DNS (registros A `@` e `www`) para o IP da VPS.
3. SyncPay: cadastrar o IP da VPS em **IPs Autorizados** e criar a chave com permissão **Venda**.
4. Na VPS (Hostinger, Campinas, Ubuntu 24.04): colar o comando único do LEIA-ME (passo 3). Ele usa `gh` para clonar o repo privado em `/opt/loja` e roda `scripts/instalar-vps.sh`, que instala Node 22, nginx, ufw, pm2 e certbot, cria o `.env` (dados em `/var/lib/loja`) e liga o HTTPS se o DNS já apontar. Atualizações: `scripts/atualizar-vps.sh`. O instalador foi testado de ponta a ponta neste container (com systemctl/ufw simulados).
5. Rodar `npm run testar-syncpay` e `npm run criar-webhook -- https://DOMINIO`, colar o `SYNCPAY_WEBHOOK_SECRET` no `.env`, trocar para `SYNCPAY_MODE=producao` e rodar `pm2 restart loja`.
6. Compra real de teste: produto a R$ 1,00 + R$ 10 de entrega. Conferir pedido pago e estoque baixando, depois reembolsar.
7. Só então desativar a Kyte.

## Outros materiais já entregues ao usuário
- Partes dos vídeos ELFBAR 7 e IGNITE 7, divididas em arquivos de até 18 MB (pasta "Lovable").
- Fotos dos produtos extraídas dos vídeos: 37 de ELFBAR e 61 de Ignite.
- Textos de entrega. O escolhido foi: "ENTREGA NO MESMO DIA EM TODA FLORIANÓPOLIS! Temos entregadores próprios rodando a cidade todos os dias...".
