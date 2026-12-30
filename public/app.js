// Loja: catálogo, carrinho (guardado no navegador), checkout e acompanhamento do Pix.
(() => {
  const $ = (s) => document.querySelector(s);
  const brl = (n) => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let config = { taxa_entrega: 0, taxa_cartao: 10 };
  let produtos = [];
  let marcaAtual = 'TODOS';
  let busca = '';
  let ordem = 'relevante';
  // Ordem das categorias no menu. Só aparecem as que têm produto à venda no site.
  const CATEGORIAS = ['ELFBAR', 'IGNITE', 'OXBAR', 'BLVK', 'LIFEPOD', 'BLACKSHEEP', 'LOST MARY', 'BLVK LIQUIDO', 'IGNITE LIQUIDOS',
    'MR FREEZE LIQUIDOS', 'ZOMO LIQUIDOS', 'RECARREGÁVEIS', 'SMOKE SPACEMAN', 'DINNER LADY', 'DOJO', 'OUTROS'];
  let carrinho = carregar('carrinho', []);
  let produtoAberto = null;
  let qtdModal = 1;
  let timerPix = null;

  function carregar(k, padrao) { try { return JSON.parse(localStorage.getItem(k)) ?? padrao; } catch { return padrao; } }
  let brindeEscolhido = localStorage.getItem('brinde') || '';
  function salvarCarrinho() { localStorage.setItem('carrinho', JSON.stringify(carrinho)); atualizarContador(); }

  async function api(url, opts = {}) {
    const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opts });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.erro || 'Erro inesperado'), { data, status: res.status });
    return data;
  }

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => { t.hidden = true; }, 2200);
  }

  // ---------- catálogo ----------
  function textoDisp(p) {
    if (p.disponivel <= 0) return ['Esgotado', 'esgotado'];
    if (p.disponivel === 1) return ['Última unidade', 'pouco'];
    if (p.disponivel <= 3) return [`Últimas ${p.disponivel} unidades`, 'pouco'];
    return [`Disponível: ${p.disponivel}`, ''];
  }
  const desconto = (p) => (p.preco_de && p.preco_de > p.preco ? Math.floor((1 - p.preco / p.preco_de) * 100 + 1e-9) : 0);

  function renderMarcas() {
    const temProduto = new Set(produtos.map((p) => p.marca));
    const marcas = ['TODOS', ...new Set([...CATEGORIAS.filter((c) => temProduto.has(c)), ...temProduto])];
    const html = marcas.map((m) => `<button type="button" data-marca="${esc(m)}" aria-pressed="${m === marcaAtual && !busca}">${m === 'TODOS' ? 'INÍCIO' : esc(m)}</button>`).join('');
    $('#marcas').innerHTML = html;
    setas();
  }

  // Setas da barra de categorias
  function setas() {
    const n = $('#marcas');
    $('#cat-esq').disabled = n.scrollLeft <= 2;
    $('#cat-dir').disabled = n.scrollLeft + n.clientWidth >= n.scrollWidth - 2;
  }
  const rolar = (dir) => { const n = $('#marcas'); n.scrollBy({ left: dir * n.clientWidth * 0.7 }); };

  // Busca por nome
  const normal = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  function renderProdutos() {
    const termos = normal(busca).split(/\s+/).filter(Boolean);
    const lista = termos.length
      ? produtos.filter((p) => { const t = normal(p.nome + ' ' + p.marca); return termos.every((w) => t.includes(w)); })
      : produtos.filter((p) => marcaAtual === 'TODOS' || p.marca === marcaAtual);
    const nome = (p) => normal(p.nome);
    const ord = {
      az: (x, y) => nome(x).localeCompare(nome(y), 'pt-BR'),
      za: (x, y) => nome(y).localeCompare(nome(x), 'pt-BR'),
      maior: (x, y) => y.preco - x.preco,
      menor: (x, y) => x.preco - y.preco,
    }[ordem];
    if (ord) lista.sort(ord);
    if (ordem === 'recentes') lista.reverse();
    $('#titulo-cat').textContent = termos.length ? `Busca: "${busca}" (${lista.length})` : (marcaAtual === 'TODOS' ? 'Todos os produtos' : marcaAtual);
    $('#vazio').hidden = lista.length > 0;
    $('#vazio').textContent = termos.length ? 'Nenhum produto encontrado para essa busca.' : 'Nenhum produto disponível nesta categoria no momento.';
    $('#produtos').innerHTML = lista.map((p) => {
      const [disp, cls] = textoDisp(p);
      const d = desconto(p);
      return `<article class="card">
        <button class="foto" data-ver="${esc(p.id)}" aria-label="Ver ${esc(p.nome)}">
          ${d ? `<span class="selo">-${d}%</span>` : ''}
          <img src="${esc(p.imagem)}" alt="${esc(p.nome)}" loading="lazy">
        </button>
        <div class="info">
          <h3><button data-ver="${esc(p.id)}">${esc(p.nome)}</button></h3>
          <p class="precos">${d ? `<s>${brl(p.preco_de)}</s> ` : ''}<span>${brl(p.preco)}</span></p>
          <p class="disp ${cls}">${disp}</p>
          ${p.disponivel <= 0
            ? '<span class="esgotado-tag">Esgotado</span>'
            : `<button class="btn-mais" data-add="${esc(p.id)}" aria-label="Adicionar ${esc(p.nome)} ao carrinho"><svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button>`}
        </div>
      </article>`;
    }).join('');
  }

  async function carregarProdutos() {
    produtos = await api('/api/produtos');
    // Ajusta o carrinho ao estoque atual.
    carrinho = carrinho
      .map((i) => ({ ...i, qtd: Math.min(i.qtd, produtos.find((p) => p.id === i.id)?.disponivel ?? 0) }))
      .filter((i) => i.qtd > 0);
    salvarCarrinho();
    renderMarcas();
    renderProdutos();
  }

  // ---------- carrinho ----------
  const noCarrinho = (id) => carrinho.find((i) => i.id === id)?.qtd || 0;

  function adicionar(id, qtd = 1) {
    const p = produtos.find((x) => x.id === id);
    if (!p) return;
    const atual = noCarrinho(id);
    const nova = Math.min(atual + qtd, p.disponivel);
    if (nova <= atual) { toast(`Só temos ${p.disponivel} unidade(s) deste sabor.`); return; }
    const item = carrinho.find((i) => i.id === id);
    if (item) item.qtd = nova; else carrinho.push({ id, qtd: nova });
    salvarCarrinho();
    toast('Adicionado ao carrinho');
  }

  function atualizarContador() {
    const n = carrinho.reduce((s, i) => s + i.qtd, 0);
    $('#contador').textContent = n;
    $('#contador').hidden = n === 0;
  }

  function totais() {
    const subtotal = carrinho.reduce((s, i) => s + (produtos.find((p) => p.id === i.id)?.preco || 0) * i.qtd, 0);
    const cartao = document.querySelector('input[name="pagamento"]:checked')?.value === 'cartao';
    const taxa = cartao ? config.taxa_cartao : config.taxa_entrega;
    const desconto = carrinho.reduce((s, i) => {
      const p = produtos.find((x) => x.id === i.id);
      return s + (p && p.preco_de > p.preco ? (p.preco_de - p.preco) * i.qtd : 0);
    }, 0);
    const qtd = carrinho.reduce((s, i) => s + i.qtd, 0);
    return { subtotal, taxa, total: subtotal + taxa, desconto, qtd, cartao, brinde: brindeAtual(qtd) };
  }
  // Oferta compre 1, leve outro de graça (ou leve N, ganhe 1): produtos do carrinho que ainda têm 1 unidade sobrando para o brinde.
  function opcoesBrinde() {
    return carrinho.map((i) => produtos.find((p) => p.id === i.id && p.disponivel > i.qtd)).filter(Boolean);
  }
  function brindeAtual(qtd) {
    const min = config.brinde_minimo || 0;
    if (!min || qtd < min) return null;
    const ops = opcoesBrinde();
    return ops.find((p) => p.id === brindeEscolhido) || ops[0] || null;
  }
  function brindeHtml(t) {
    const min = config.brinde_minimo || 0;
    if (!min) return '';
    if (t.qtd < min) {
      const falta = min - t.qtd;
      return `<div class="brinde">🎁 <strong>${min === 1 ? 'Compre 1, leve outro de GRAÇA!' : `Leve ${min}, ganhe 1!`}</strong> Adicione mais ${falta} produto${falta > 1 ? 's' : ''} e ganhe 1 de brinde.</div>`;
    }
    const ops = opcoesBrinde();
    if (!ops.length) return '<div class="brinde">🎁 Você ganhou 1 brinde, mas os produtos do carrinho estão sem unidade extra no estoque.</div>';
    if (ops.length === 1) return `<div class="brinde">🎁 <strong>Você ganhou mais 1 ${esc(ops[0].nome)} de GRAÇA!</strong></div>`;
    return `<div class="brinde"><label><span>🎁 <strong>Você ganhou 1 brinde!</strong> Escolha qual:</span>
      <select id="sel-brinde">${ops.map((p) => `<option value="${esc(p.id)}"${t.brinde && t.brinde.id === p.id ? ' selected' : ''}>${esc(p.nome)}</option>`).join('')}</select></label></div>`;
  }
  function resumoHtml() {
    const t = totais();
    const entrega = t.taxa > 0 ? brl(t.taxa) : '<strong class="gratis">Grátis</strong>';
    return `<div><span>${t.qtd} ${t.qtd === 1 ? 'item' : 'itens'}</span><span>${brl(t.subtotal + t.desconto)}</span></div>
      ${t.desconto > 0 ? `<div><span>Descontos</span><span>-${brl(t.desconto)}</span></div>` : ''}
      ${t.brinde ? `<div><span>🎁 Brinde: ${esc(t.brinde.nome)}</span><strong class="gratis">Grátis</strong></div>` : ''}
      <div><span>${t.cartao ? 'Entrega + taxa do cartão' : 'Entrega no mesmo dia (Pix)'}</span><span>${entrega}</span></div>
      <div class="total"><span>Total</span><span>${brl(t.total)}</span></div>`;
  }

  function renderCarrinho() {
    const box = $('#carrinho-itens');
    if (!carrinho.length) {
      box.innerHTML = '<p class="vazio">Seu carrinho está vazio.</p>';
      $('#carrinho-resumo').innerHTML = '';
      $('#carrinho-brinde').innerHTML = '';
      $('#ir-checkout').disabled = true;
      return;
    }
    box.innerHTML = carrinho.map((i) => {
      const p = produtos.find((x) => x.id === i.id);
      if (!p) return '';
      return `<div class="item">
        <img src="${esc(p.imagem)}" alt="">
        <div><p>${esc(p.nome)}</p><p><strong>${brl(p.preco * i.qtd)}</strong></p>
          <button class="remover" data-remover="${esc(p.id)}">Remover</button></div>
        <div class="qtd"><button data-menos="${esc(p.id)}" aria-label="Diminuir">−</button><output>${i.qtd}</output><button data-mais="${esc(p.id)}" aria-label="Aumentar">+</button></div>
      </div>`;
    }).join('');
    $('#carrinho-brinde').innerHTML = brindeHtml(totais());
    $('#carrinho-resumo').innerHTML = resumoHtml();
    $('#ir-checkout').disabled = false;
  }

  // ---------- produto ----------
  function abrirProduto(id) {
    const p = produtos.find((x) => x.id === id);
    if (!p) return;
    produtoAberto = p;
    qtdModal = 1;
    $('#pd-img').src = p.imagem;
    $('#pd-img').alt = p.nome;
    $('#pd-marca').textContent = p.marca;
    $('#pd-nome').textContent = p.nome;
    $('#pd-de').textContent = desconto(p) ? brl(p.preco_de) : '';
    $('#pd-preco').textContent = brl(p.preco);
    const [disp, cls] = textoDisp(p);
    $('#pd-disp').textContent = disp;
    $('#pd-disp').className = `disp ${cls}`;
    $('#pd-desc').textContent = p.descricao || '';
    $('#pd-qtd').textContent = 1;
    $('#pd-add').disabled = p.disponivel <= 0;
    $('#dlg-produto').showModal();
  }

  // ---------- checkout ----------
  function mascaraCpf(v) {
    return v.replace(/\D/g, '').slice(0, 11).replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
  }
  function mascaraTel(v) {
    const d = v.replace(/\D/g, '').slice(0, 11);
    if (d.length <= 10) return d.replace(/(\d{2})(\d)/, '($1) $2').replace(/(\d{4})(\d)/, '$1-$2');
    return d.replace(/(\d{2})(\d)/, '($1) $2').replace(/(\d{5})(\d)/, '$1-$2');
  }

  async function enviarCheckout(ev) {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const erro = $('#checkout-erro');
    erro.hidden = true;
    const btn = $('#btn-pagar');
    btn.disabled = true;
    const cartao = f.get('pagamento') === 'cartao';
    btn.textContent = cartao ? 'Enviando pedido…' : 'Gerando Pix…';
    try {
      const pedido = await api('/api/pedidos', {
        method: 'POST',
        body: JSON.stringify({
          itens: carrinho,
          brinde: totais().brinde?.id || null,
          pagamento: cartao ? 'cartao' : 'pix',
          cliente: { nome: f.get('nome'), cpf: f.get('cpf'), telefone: f.get('telefone'), email: f.get('email') },
          entrega: { endereco: f.get('endereco'), bairro: f.get('bairro'), complemento: f.get('complemento') },
          observacao: f.get('observacao'),
          maior_de_idade: f.get('maior_de_idade') === 'on',
        }),
      });
      localStorage.setItem('ultimoPedido', pedido.id);
      carrinho = [];
      salvarCarrinho();
      $('#dlg-checkout').close();
      if (pedido.pagamento === 'cartao') { localStorage.removeItem('ultimoPedido'); mostrarCartao(pedido); carregarProdutos(); }
      else mostrarPix(pedido);
    } catch (e) {
      erro.textContent = e.message;
      erro.hidden = false;
      if (e.status === 409) carregarProdutos();
    } finally {
      btn.disabled = false;
      atualizarBotaoPagar();
    }
  }

  function atualizarBotaoPagar() {
    const nenhum = config.pix === false && config.cartao === false;
    $('#sem-pagamento').hidden = !nenhum;
    $('#btn-pagar').disabled = nenhum;
    const cartao = document.querySelector('input[name="pagamento"]:checked')?.value === 'cartao';
    $('#btn-pagar').textContent = nenhum ? 'Indisponível no momento' : cartao ? 'Enviar pedido' : 'Gerar Pix';
    $('#campos-pix').hidden = cartao || nenhum;
    $('#checkout-resumo').innerHTML = resumoHtml();
  }

  function mostrarCartao(pedido) {
    for (const id of ['#pix-aguardando', '#pix-pago', '#pix-falhou']) $(id).hidden = true;
    $('#cartao-ok').hidden = false;
    $('#cartao-total').textContent = brl(pedido.total);
    $('#cartao-pedido').textContent = pedido.id.slice(0, 8).toUpperCase();
    if (!$('#dlg-pix').open) $('#dlg-pix').showModal();
  }

  function mostrarPix(pedido) {
    $('#cartao-ok').hidden = true;
    $('#pix-aguardando').hidden = pedido.status !== 'pending';
    $('#pix-pago').hidden = pedido.status !== 'completed';
    $('#pix-falhou').hidden = ['pending', 'completed'].includes(pedido.status);
    $('#pix-pedido').textContent = pedido.id.slice(0, 8).toUpperCase();
    $('#pix-simulado').hidden = !config.simulado;
    if (pedido.status === 'pending') {
      $('#pix-qr').src = pedido.qr_code;
      $('#pix-code').value = pedido.pix_code;
      $('#pix-total').textContent = brl(pedido.total);
      $('#pix-valor-conf').textContent = brl(pedido.total);
      if (config.pix_recebedor) $('#pix-recebedor').textContent = `"${config.pix_recebedor}"`;
    } else if (pedido.status !== 'completed') {
      $('#pix-falhou-texto').textContent = `Status do pagamento: ${pedido.status_texto}. Se você pagou, fale com a gente.`;
    }
    if (!$('#dlg-pix').open) $('#dlg-pix').showModal();
    clearTimeout(timerPix);
    if (pedido.status === 'pending') {
      timerPix = setTimeout(async () => {
        try { mostrarPix(await api(`/api/pedidos/${pedido.id}`)); } catch { timerPix = setTimeout(() => mostrarPix(pedido), 8000); }
      }, 5000);
    } else {
      localStorage.removeItem('ultimoPedido');
      if (pedido.status === 'completed') carregarProdutos();
    }
  }

  // ---------- eventos ----------
  // Cliques rápidos no + não selecionam o texto do produto ao lado.
  document.addEventListener('mousedown', (e) => { if (e.detail > 1 && e.target.closest('.btn-mais, .barra-btn, .marcas button')) e.preventDefault(); });
  document.addEventListener('click', (e) => {
    const t = e.target.closest('button, a');
    if (!t) return;
    if (t.dataset.marca) {
      marcaAtual = t.dataset.marca;
      if (busca) { busca = ''; $('#campo-busca').value = ''; }
      renderMarcas(); renderProdutos();
      const topo = $('#vitrine').getBoundingClientRect().top;
      if (topo < 0) $('#vitrine').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    }
    if (t.dataset.ver) abrirProduto(t.dataset.ver);
    if (t.dataset.add) adicionar(t.dataset.add);
    if (t.dataset.remover) { carrinho = carrinho.filter((i) => i.id !== t.dataset.remover); salvarCarrinho(); renderCarrinho(); }
    if (t.dataset.mais) { adicionar(t.dataset.mais); renderCarrinho(); }
    if (t.dataset.menos) {
      const item = carrinho.find((i) => i.id === t.dataset.menos);
      if (item) { item.qtd -= 1; if (item.qtd <= 0) carrinho = carrinho.filter((i) => i !== item); }
      salvarCarrinho();
      renderCarrinho();
    }
    if (t.hasAttribute('data-fechar')) {
      const dlg = t.closest('dialog');
      dlg.close();
      if (dlg.id === 'dlg-pix') clearTimeout(timerPix);
    }
  });

  $('#ordem').addEventListener('change', (e) => { ordem = e.target.value; renderProdutos(); });
  document.querySelectorAll('[data-visao]').forEach((bt) => bt.addEventListener('click', () => {
    document.querySelectorAll('[data-visao]').forEach((o) => o.setAttribute('aria-pressed', String(o === bt)));
    $('#produtos').classList.toggle('lista', bt.dataset.visao === 'lista');
  }));
  $('#cat-esq').addEventListener('click', () => rolar(-1));
  $('#cat-dir').addEventListener('click', () => rolar(1));
  $('#marcas').addEventListener('scroll', setas, { passive: true });
  addEventListener('resize', setas);
  $('#btn-busca').addEventListener('click', () => {
    const aberto = $('#busca').hidden;
    $('#busca').hidden = !aberto;
    $('#btn-busca').setAttribute('aria-expanded', String(aberto));
    if (aberto) $('#campo-busca').focus();
    else if (busca) { busca = ''; $('#campo-busca').value = ''; renderMarcas(); renderProdutos(); }
  });
  $('#campo-busca').addEventListener('input', (e) => {
    busca = e.target.value.trim();
    renderMarcas(); renderProdutos();
  });

  $('#abrir-carrinho').addEventListener('click', () => { renderCarrinho(); $('#dlg-carrinho').showModal(); });
  $('#carrinho-brinde').addEventListener('change', (ev) => {
    if (ev.target.id !== 'sel-brinde') return;
    brindeEscolhido = ev.target.value;
    localStorage.setItem('brinde', brindeEscolhido);
    $('#carrinho-resumo').innerHTML = resumoHtml();
  });
  $('#ir-checkout').addEventListener('click', () => {
    $('#dlg-carrinho').close();
    $('#checkout-erro').hidden = true;
    atualizarBotaoPagar();
    const salvo = carregar('dadosCliente', {});
    const form = $('#form-checkout');
    for (const [k, v] of Object.entries(salvo)) if (form.elements[k] && !form.elements[k].value) form.elements[k].value = v;
    $('#dlg-checkout').showModal();
  });
  $('#form-checkout').addEventListener('submit', (e) => {
    const f = new FormData(e.target);
    const lembrar = {};
    for (const k of ['nome', 'telefone', 'email', 'endereco', 'bairro', 'complemento']) lembrar[k] = f.get(k);
    localStorage.setItem('dadosCliente', JSON.stringify(lembrar));
    enviarCheckout(e);
  });
  document.querySelectorAll('input[name="pagamento"]').forEach((r) => r.addEventListener('change', atualizarBotaoPagar));
  $('#form-checkout').elements.cpf.addEventListener('input', (e) => { e.target.value = mascaraCpf(e.target.value); });
  $('#form-checkout').elements.telefone.addEventListener('input', (e) => { e.target.value = mascaraTel(e.target.value); });

  $('#pd-menos').addEventListener('click', () => { qtdModal = Math.max(1, qtdModal - 1); $('#pd-qtd').textContent = qtdModal; });
  $('#pd-mais').addEventListener('click', () => {
    qtdModal = Math.min(qtdModal + 1, Math.max(1, (produtoAberto?.disponivel || 1) - noCarrinho(produtoAberto?.id)));
    $('#pd-qtd').textContent = qtdModal;
  });
  $('#pd-add').addEventListener('click', () => { adicionar(produtoAberto.id, qtdModal); $('#dlg-produto').close(); });

  $('#pix-copiar').addEventListener('click', async () => {
    const code = $('#pix-code').value;
    try { await navigator.clipboard.writeText(code); } catch { $('#pix-code').select(); document.execCommand('copy'); }
    toast('Código Pix copiado!');
  });

  // Fecha o diálogo ao clicar fora dele.
  document.querySelectorAll('dialog:not(#dlg-idade)').forEach((d) => d.addEventListener('click', (e) => { if (e.target === d) d.close(); }));
  $('#dlg-idade').addEventListener('cancel', (e) => e.preventDefault());
  $('#idade-sim').addEventListener('click', () => { localStorage.setItem('maior18', '1'); $('#dlg-idade').close(); });

  // Contagem regressiva até o fim real da oferta; ao zerar, tira a faixa e o brinde.
  function iniciarContador(fimIso) {
    const fim = Date.parse(fimIso || '');
    if (!fim) return;
    const el = $('#aviso-contador');
    const dois = (n) => String(n).padStart(2, '0');
    const tick = () => {
      const s = Math.floor((fim - Date.now()) / 1000);
      if (s <= 0) {
        clearInterval(timer);
        $('#aviso').hidden = true;
        config.brinde_minimo = 0;
        if ($('#dlg-carrinho').open) renderCarrinho();
        return;
      }
      const d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60;
      el.textContent = `A oferta acaba em ${d > 0 ? `${d} dia${d > 1 ? 's' : ''} e ` : ''}${dois(h)}:${dois(m)}:${dois(s % 60)}`;
      el.hidden = false;
    };
    const timer = setInterval(tick, 1000);
    tick();
  }

  // ---------- início ----------
  (async () => {
    if (!localStorage.getItem('maior18')) $('#dlg-idade').showModal();
    try {
      config = await api('/api/config');
      document.title = config.loja;
      $('#taxa-cartao-txt').textContent = brl(config.taxa_cartao);
      if (config.pix === false) {
        $('#op-pix').classList.add('pag-off');
        $('#op-pix input').disabled = true;
        $('#op-pix .pag-desc').innerHTML = config.cartao === false
          ? '<strong>Pix em manutenção.</strong> Volta em breve.'
          : '<strong>Pix em manutenção.</strong> Volta em breve. Por enquanto, pague com cartão na entrega.';
        document.querySelector('input[name="pagamento"][value="cartao"]').checked = true;
        atualizarBotaoPagar();
      }
      if (config.cartao === false) {
        $('#op-cartao').hidden = true;
        $('#op-cartao input').checked = false;
        if (config.pix !== false) $('#op-pix input').checked = true;
      }
      atualizarBotaoPagar();
      if (config.gateway) document.querySelectorAll('.gw-nome').forEach((el) => { el.textContent = config.gateway; });
      if (config.aviso) {
        $('#aviso-texto').textContent = config.aviso;
        if (config.aviso_titulo) $('#aviso-titulo').textContent = config.aviso_titulo;
        $('#aviso').hidden = false;
        iniciarContador(config.oferta_fim);
      }
      await carregarProdutos();
    } catch {
      $('#produtos').innerHTML = '<p class="vazio">Não foi possível carregar os produtos. Atualize a página.</p>';
    }
    atualizarContador();
    // Se o cliente fechou a página antes de pagar, retoma o Pix pendente.
    const ultimo = localStorage.getItem('ultimoPedido');
    if (ultimo) {
      try {
        const p = await api(`/api/pedidos/${ultimo}`);
        if (p.status === 'pending' || p.status === 'completed') mostrarPix(p); else localStorage.removeItem('ultimoPedido');
      } catch { localStorage.removeItem('ultimoPedido'); }
    }
  })();
})();
