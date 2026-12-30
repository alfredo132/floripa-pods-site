// Ajustes de preço que rodam UMA vez na loja de verdade (os preços ficam em DATA_DIR, fora do Git).
// Cada ajuste tem um nome; depois de aplicado, o nome fica gravado em ajustes-aplicados.json
// e ele nunca roda de novo, para não desfazer preços mudados depois no painel.
const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const ARQUIVO = path.join(DATA_DIR, 'ajustes-aplicados.json');

// Maior preço terminado em ,90 que não passa do valor (ex.: 103,92 -> 103,90).
const terminaEm90 = (v) => (Math.floor((Math.floor(v * 100 + 1e-6) - 90) / 100) * 100 + 90) / 100;

const AJUSTES = [
  {
    nome: 'desconto-20-2026-12-30',
    descricao: 'Todos os produtos com 20% de desconto sobre o preço cheio, terminando em ,90',
    aplicar(produtos) {
      let n = 0;
      for (const p of produtos) {
        if (!(p.preco_de > 0)) continue;
        const novo = terminaEm90(p.preco_de * 0.8);
        if (novo > 0 && novo !== p.preco) { p.preco = novo; n += 1; }
      }
      return n;
    },
  },
];

async function aplicarPendentes() {
  let feitos = [];
  try { feitos = JSON.parse(fs.readFileSync(ARQUIVO, 'utf8')); } catch { feitos = []; }
  for (const a of AJUSTES) {
    if (feitos.includes(a.nome)) continue;
    const n = await store.mutate(() => a.aplicar(store._products()));
    feitos.push(a.nome);
    fs.writeFileSync(ARQUIVO, JSON.stringify(feitos, null, 2));
    console.log(`Ajuste de preços "${a.nome}" aplicado: ${n} produto(s) alterado(s).`);
  }
}

module.exports = { aplicarPendentes, terminaEm90, AJUSTES };
