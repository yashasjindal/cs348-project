// R11 (concurrency): several browser tabs click "+" on the same basket item at the same moment.
// Each click runs the transaction from POST /api/basket/items/:pid (backend/src/routes/basket.js):
//
//   START TRANSACTION;
//   SELECT bid FROM Basket WHERE uid = ? FOR UPDATE;          -- left out in the "without" runs
//   SELECT quantity FROM BasketItem WHERE bid = ? AND pid = ?;
//   UPDATE BasketItem SET quantity = <quantity + 1> WHERE bid = ? AND pid = ?;
//   UPDATE Basket SET updated_at = CURRENT_TIMESTAMP WHERE bid = ?;
//   COMMIT;
//
// Without FOR UPDATE, clicks that run together read the same quantity and overwrite each other's
// write (lost updates), so the final quantity ends up well below 1 + CLICKS. With it, each click
// waits for the one before to commit and then reads the new quantity, so it ends at exactly 1 + CLICKS.
//
// Usage (needs `npm install` in backend/ first, for mysql2):
//   node db/production/basket-race.mjs
// Override the defaults with DB_USER, DB_PASSWORD, DB_NAME, DB_HOST, CLICKS (default 20) and
// RUNS (default 5).
//
// It only adds and deletes the test user 'frank' (their basket and items go with them via
// ON DELETE CASCADE).

import { createRequire } from 'node:module';

const require = createRequire(new URL('../../backend/package.json', import.meta.url));
const mysql = require('mysql2/promise');

const cfg = {
  host: process.env.DB_HOST ?? '127.0.0.1',
  user: process.env.DB_USER ?? 'smartcart',
  password: process.env.DB_PASSWORD ?? 'smartcart_dev',
  database: process.env.DB_NAME ?? 'smartcart_prod',
};
const CLICKS = Number(process.env.CLICKS ?? 20);
const RUNS = Number(process.env.RUNS ?? 5);
// A real bcrypt hash of a test password; the account is never logged into.
const HASH = '$2b$10$WZFKudfjvIr3qdKudJbuFu63QDBzokqxSlDk.6NmSj3tEVQSDb.ZW';

// One "+" click, as basket.js runs it.
async function click(conn, uid, pid, lock) {
  await conn.beginTransaction();
  try {
    const [[basket]] = await conn.execute(`SELECT bid FROM Basket WHERE uid = ?${lock ? ' FOR UPDATE' : ''}`, [uid]);
    const [[item]] = await conn.execute('SELECT quantity FROM BasketItem WHERE bid = ? AND pid = ?', [basket.bid, pid]);
    await conn.execute('UPDATE BasketItem SET quantity = ? WHERE bid = ? AND pid = ?', [item.quantity + 1, basket.bid, pid]);
    await conn.execute('UPDATE Basket SET updated_at = CURRENT_TIMESTAMP WHERE bid = ?', [basket.bid]);
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  }
}

// Starts all clicks at once, each on its own connection, and returns the final quantity.
async function run(pool, admin, uid, bid, pid, lock) {
  await admin.execute('UPDATE BasketItem SET quantity = 1 WHERE bid = ? AND pid = ?', [bid, pid]);
  const conns = await Promise.all(Array.from({ length: CLICKS }, () => pool.getConnection()));
  const start = performance.now();
  try {
    await Promise.all(conns.map((conn) => click(conn, uid, pid, lock)));
  } finally {
    conns.forEach((conn) => conn.release());
  }
  const ms = performance.now() - start;
  const [[{ quantity }]] = await admin.execute('SELECT quantity FROM BasketItem WHERE bid = ? AND pid = ?', [bid, pid]);
  return { quantity, ms };
}

const admin = await mysql.createConnection(cfg);
const pool = mysql.createPool({ ...cfg, connectionLimit: CLICKS });
// The UNIQUE username rejects this if 'frank' already exists, so the script never touches an
// existing account, and cleanup below deletes only the uid inserted here.
let uid;
try {
  const [user] = await admin.execute("INSERT INTO User (username, password_hash) VALUES ('frank', ?)", [HASH]);
  uid = user.insertId;
} catch (err) {
  if (err.code !== 'ER_DUP_ENTRY') throw err;
  console.error("User 'frank' already exists in this database; leaving it alone and stopping.");
  process.exit(1);
}
try {
  const [basket] = await admin.execute('INSERT INTO Basket (uid) VALUES (?)', [uid]);
  const bid = basket.insertId;
  const [[product]] = await admin.query('SELECT pid, name FROM Product ORDER BY pid LIMIT 1');
  await admin.execute('INSERT INTO BasketItem (bid, pid, quantity) VALUES (?, ?, 1)', [bid, product.pid]);
  console.log(`Basket item: ${product.name} (pid ${product.pid}) at quantity 1; ${CLICKS} concurrent "+" clicks per run, ${RUNS} runs each.\n`);

  for (const lock of [false, true]) {
    const results = [];
    for (let i = 0; i < RUNS; i++) results.push(await run(pool, admin, uid, bid, product.pid, lock));
    const quantities = results.map((r) => r.quantity);
    const lost = quantities.map((q) => 1 + CLICKS - q);
    const [fewest, most] = [Math.min(...lost), Math.max(...lost)];
    const times = results.map((r) => r.ms).sort((a, b) => a - b);
    console.log(`${lock ? 'With' : 'Without'} FOR UPDATE: final quantity ${quantities.join(', ')} (expected ${1 + CLICKS}); `
      + `clicks lost per run: ${fewest === most ? fewest : `${fewest}-${most}`} of ${CLICKS}; `
      + `median ${times[(times.length - 1) >> 1].toFixed(1)} ms per run`);
  }
} finally {
  await admin.execute('DELETE FROM User WHERE uid = ?', [uid]);
  await pool.end();
  await admin.end();
}
