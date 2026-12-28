// Painel: pedidos e estoque. As rotas /api/admin exigem usuário e senha.
(() => {
  const $ = (s) => document.querySelector(s);
  const brl = (n) => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const data = (iso) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  const ENTREGA = { novo: 'Novo', separando: 'Separando', saiu: 'Saiu para entrega', entregue: 'Entregue', cancelado: 'Cancelado' };
  let dados = null;

  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 2000);
  }
  async function api(url, body) {
    const res = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.erro || `Erro ${res.status}`);
    return j;
  }

  function renderPedidos() {
    const soPagos = $('#so-pagos').checked;
    const esconder = $('#esconder-entregues').checked;
    const lista = dados.pedidos.filter((o) => (!soPagos || ['completed', 'na_entrega'].includes(o.status))
      && (!esconder || !['entregue', 'cancelado'].includes(o.status_entrega)));
    if (!lista.length) { $('#lista-pedidos').innerHTML = '<p class="vazio">Nenhum pedido para mostrar.</p>'; return; }
    $('#lista-pedidos').innerHTML = lista.map((o) => {
      const ruim = ['failed', 'refused', 'three_ds_failed', 'refunded', 'chargeback', 'med', 'refunding', 'erro'].includes(o.status);
      const e = o.entrega || {};
      const tel = String(o.cliente?.telefone || '');
      return `<article class="pedido ${['completed', 'na_entrega'].includes(o.status) ? 'pago' : ''}">
        <div class="linha">
          <strong>#${esc(o.id.slice(0, 8).toUpperCase())} · ${esc(data(o.created_at))}</strong>
          <span class="tag ${esc(o.status)} ${ruim ? 'ruim' : ''}">${esc(dados.status[o.status] || o.status)}</span>
        </div>
        ${o.alerta ? `<p class="alerta">${esc(o.alerta)}</p>` : ''}
        <ul>${o.itens.map((i) => `<li>${i.qtd}× ${esc(i.nome)}: ${brl(i.preco * i.qtd)}</li>`).join('')}</ul>
        <p>${o.pagamento === 'cartao' ? '<strong>💳 Cartão na entrega</strong> (taxa ' + brl(o.taxa_entrega) + ')' : 'Pix · entrega ' + (o.taxa_entrega > 0 ? brl(o.taxa_entrega) : 'grátis')} · <strong>Total: ${brl(o.total)}</strong></p>
        <p><strong>${esc(o.cliente?.nome)}</strong> · ${tel ? `<a href="tel:+55${esc(tel)}">${esc(tel)}</a>` : ''} · ${esc(o.cliente?.email)}</p>
        <p>${esc(e.endereco || [e.rua, e.numero].filter(Boolean).join(', '))}${e.complemento ? ` - ${esc(e.complemento)}` : ''} · ${esc(e.bairro)}, Florianópolis${e.referencia ? ` · Ref.: ${esc(e.referencia)}` : ''}</p>
        ${o.observacao ? `<p>Obs.: ${esc(o.observacao)}</p>` : ''}
        <div class="linha">
          <label>Entrega:
            <select data-entrega="${esc(o.id)}">${Object.entries(ENTREGA).map(([k, v]) => `<option value="${k}" ${o.status_entrega === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
          </label>
          ${dados.simulado && o.status === 'pending' ? `<button class="btn-mini" data-simular="${esc(o.id)}">Simular pagamento</button>` : ''}
        </div>
      </article>`;
    }).join('');
  }

  function renderProdutos() {
    $('#tabela-produtos').innerHTML = dados.produtos.map((p) => `<tr>
      <td><img src="${esc(p.imagem)}" alt=""></td>
      <td>${esc(p.nome)}</td>
      <td><input type="number" min="0" step="1" value="${p.estoque}" data-campo="estoque" data-id="${esc(p.id)}"></td>
      <td>${p.reservado || 0}</td>
      <td><input type="number" min="1" step="0.01" value="${p.preco}" data-campo="preco" data-id="${esc(p.id)}"></td>
      <td><input type="number" min="0" step="0.01" value="${p.preco_de ?? ''}" data-campo="preco_de" data-id="${esc(p.id)}"></td>
      <td><input type="checkbox" ${p.ativo !== false ? 'checked' : ''} data-campo="ativo" data-id="${esc(p.id)}"></td>
    </tr>`).join('');
  }

  async function carregar() {
    dados = await api('/api/admin/dados');
    $('#modo').hidden = !dados.simulado;
    $('#modo').textContent = 'Modo de teste (simulado): os pagamentos não são reais. Rode o script de ligar o gateway (SyncPay ou FlevoPay) para passar a receber de verdade.';
    renderPedidos();
    renderProdutos();
  }

  document.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.aba) {
      document.querySelectorAll('[data-aba]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      $('#aba-pedidos').hidden = b.dataset.aba !== 'pedidos';
      $('#aba-estoque').hidden = b.dataset.aba !== 'estoque';
    }
    if (b.dataset.simular) {
      try { await api(`/api/admin/pedidos/${b.dataset.simular}/simular-pagamento`, {}); toast('Pagamento simulado'); await carregar(); } catch (err) { toast(err.message); }
    }
  });
  document.addEventListener('change', async (e) => {
    const el = e.target;
    try {
      if (el.dataset.entrega) {
        await api(`/api/admin/pedidos/${el.dataset.entrega}/entrega`, { status_entrega: el.value });
        toast('Status de entrega salvo');
        await carregar();
      } else if (el.dataset.campo) {
        const valor = el.type === 'checkbox' ? el.checked : el.value;
        await api(`/api/admin/produtos/${el.dataset.id}`, { [el.dataset.campo]: valor });
        toast('Produto salvo');
        await carregar();
      } else if (el.id === 'so-pagos' || el.id === 'esconder-entregues') {
        renderPedidos();
      }
    } catch (err) { toast(err.message); }
  });
  $('#atualizar').addEventListener('click', () => carregar().then(() => toast('Atualizado')));
  carregar().catch((err) => { $('#lista-pedidos').innerHTML = `<p class="erro">${esc(err.message)}</p>`; });
  setInterval(() => { if (!document.hidden && !document.activeElement?.matches('input, select')) carregar().catch(() => {}); }, 30000);
})();
