// Armazenamento simples em arquivos JSON (produtos e pedidos).
// Todas as escritas passam por uma fila, para nunca gravar duas vezes ao mesmo tempo.
const fs = require('node:fs');
const path = require('node:path');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const PRODUCTS_FILE = path.join(DATA_DIR, 'products.json');
const ORDERS_FILE = path.join(DATA_DIR, 'orders.json');
const EVENTS_FILE = path.join(DATA_DIR, 'processed-events.json');

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
}

function writeJsonAtomic(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

let products = readJson(PRODUCTS_FILE, []);
let orders = readJson(ORDERS_FILE, []);
let processedEvents = new Set(readJson(EVENTS_FILE, []));

// Fila: cada mutação roda inteira antes da próxima começar.
let queue = Promise.resolve();
function mutate(fn) {
  const run = queue.then(() => {
    const result = fn();
    writeJsonAtomic(PRODUCTS_FILE, products);
    writeJsonAtomic(ORDERS_FILE, orders);
    writeJsonAtomic(EVENTS_FILE, [...processedEvents].slice(-5000));
    return result;
  });
  queue = run.catch(() => {});
  return run;
}

const store = {
  listProducts: () => products,
  getProduct: (id) => products.find((p) => p.id === id),
  listOrders: () => orders,
  getOrder: (id) => orders.find((o) => o.id === id),
  getOrderByTransaction: (ref) => orders.find((o) => o.transaction_id === ref),
  hasProcessedEvent: (id) => processedEvents.has(id),
  mutate,
  // Usado só dentro de mutate():
  _products: () => products,
  _orders: () => orders,
  _markEvent: (id) => processedEvents.add(id),
};

module.exports = store;
