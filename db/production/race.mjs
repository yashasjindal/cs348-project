// R11 (concurrency): two sessions sign up the same username at the same time.
// Each session runs the check-then-insert sign-up (SELECT the name, then INSERT the User and their
// Basket) in the interleaving below, once without and once with UNIQUE (username):
//
//   A: START TRANSACTION; A: SELECT (name free)   B: START TRANSACTION; B: SELECT (name free)
//   A: INSERT User + Basket                       B: INSERT User + Basket
//   A: COMMIT                                     B: COMMIT (or ROLLBACK after a duplicate-key error)
//
// Without the constraint both sign-ups succeed and there are two users with the same name. With it,
// B's INSERT waits for A's transaction and then fails with error 1062. Each case is printed step by
// step, then timed over RUNS runs (median). A last pair of runs has B sign up a different name, to
// show that different usernames don't wait on each other.
//
// Usage (needs `npm install` in backend/ first, for mysql2):
//   node db/production/race.mjs
// Override the defaults with DB_USER, DB_PASSWORD, DB_NAME, DB_HOST, RUNS (default 10) and
// GAP (milliseconds between steps, default 100; it stands in for the app's work between statements).
//
// The script drops uq_user_username for the "without" runs and always puts it back. It only adds
// and deletes the test users 'dana' and 'erin' (their baskets go with them via ON DELETE CASCADE).

import { createRequire } from 'node:module';

const require = createRequire(new URL('../../backend/package.json', import.meta.url));
const mysql = require('mysql2/promise');

const cfg = {
  host: process.env.DB_HOST ?? '127.0.0.1',
  user: process.env.DB_USER ?? 'smartcart',
  password: process.env.DB_PASSWORD ?? 'smartcart_dev',
  database: process.env.DB_NAME ?? 'smartcart_prod',
};
const RUNS = Number(process.env.RUNS ?? 10);
const GAP = Number(process.env.GAP ?? 100);
// Real bcrypt hashes of test passwords, so the two sign-ups are distinguishable.
const HASH_A = '$2b$10$WZFKudfjvIr3qdKudJbuFu63QDBzokqxSlDk.6NmSj3tEVQSDb.ZW';
const HASH_B = '$2b$10$jmiqauwe9IxFHqtUCFIjI.BNTuBwI03DIx6Usrr3WQaRKo7idksHm';
const TEST_NAMES = "('dana', 'erin')";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const median = (xs) => {
  const s = [...xs].sort((p, q) => p - q);
  return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2;
};

// One run of the interleaving. Returns each session's time, B's INSERT time and the final rows.
async function race(admin, nameB, print) {
  const A = await mysql.createConnection(cfg);
  const B = await mysql.createConnection(cfg);
  const log = [];
  const t0 = performance.now();
  const step = async (who, conn, sql, params = []) => {
    const start = performance.now();
    let result;
    try {
      const [res] = await conn.query(sql, params);
      result = Array.isArray(res) ? `${res.length} row(s)` : `OK, ${res.affectedRows} row(s) affected`;
    } catch (err) {
      result = `ERROR ${err.errno}: ${err.message}`;
    }
    log.push({ who, sql: mysql.format(sql, params), result, at: start - t0, took: performance.now() - start });
    return result;
  };
  const signUp = 'INSERT INTO User (username, password_hash) VALUES (?, ?)';
  const basket = 'INSERT INTO Basket (uid) VALUES (LAST_INSERT_ID())';
  const check = 'SELECT uid FROM User WHERE username = ?';

  const aStart = performance.now();
  await step('A', A, 'START TRANSACTION'); await sleep(GAP);
  await step('A', A, check, ['dana']); await sleep(GAP);
  const bStart = performance.now();
  await step('B', B, 'START TRANSACTION'); await sleep(GAP);
  await step('B', B, check, [nameB]); await sleep(GAP);
  await step('A', A, signUp, ['dana', HASH_A]);
  await step('A', A, basket); await sleep(GAP);
  // B's INSERT can block on A's uncommitted row, so A goes on to commit without waiting for it.
  let bEnd;
  const sessionB = (async () => {
    const result = await step('B', B, signUp, [nameB, HASH_B]);
    if (result.startsWith('ERROR')) {
      await step('B', B, 'ROLLBACK');
    } else {
      await step('B', B, basket); await sleep(GAP);
      await step('B', B, 'COMMIT');
    }
    bEnd = performance.now();
  })();
  await sleep(GAP);
  await step('A', A, 'COMMIT');
  const aEnd = performance.now();
  await sessionB;
  await A.end();
  await B.end();

  const [rows] = await admin.query(
    `SELECT u.uid, u.username, IF(u.password_hash = ?, 'A', 'B') AS signed_up_by, b.bid
     FROM User u LEFT JOIN Basket b ON b.uid = u.uid
     WHERE u.username IN ${TEST_NAMES} ORDER BY u.uid`,
    [HASH_A],
  );
  await admin.query(`DELETE FROM User WHERE username IN ${TEST_NAMES}`);

  if (print) {
    log.sort((x, y) => x.at - y.at);
    for (const l of log) {
      console.log(`${l.at.toFixed(1).padStart(8)} ms  ${l.who}: ${l.sql}`);
      console.log(`${' '.repeat(15)}-> ${l.result}  (${l.took.toFixed(1)} ms)`);
    }
    console.log('Final rows:');
    console.table(rows);
  }
  const bInsert = log.find((l) => l.who === 'B' && l.sql.startsWith('INSERT INTO User'));
  return { a: aEnd - aStart, b: bEnd - bStart, bInsert: bInsert.took, rows: rows.length };
}

async function measure(admin, title, nameB) {
  console.log(`\n=== ${title} (${GAP} ms between steps)\n`);
  await race(admin, nameB, true);
  const runs = [];
  for (let i = 0; i < RUNS; i++) runs.push(await race(admin, nameB, false));
  const ms = (key) => median(runs.map((r) => r[key])).toFixed(1);
  console.log(`Median of ${RUNS} runs: session A ${ms('a')} ms, session B ${ms('b')} ms, B's INSERT ${ms('bInsert')} ms`);
}

async function hasConstraint(admin) {
  const [rows] = await admin.query("SHOW INDEX FROM User WHERE Key_name = 'uq_user_username'");
  return rows.length > 0;
}

const admin = await mysql.createConnection(cfg);
const [[{ existing }]] = await admin.query(`SELECT COUNT(*) AS existing FROM User WHERE username IN ${TEST_NAMES}`);
if (existing > 0) {
  console.error(`${cfg.database} already has a user named dana or erin; rename or delete them first.`);
  process.exit(1);
}
const [[{ iso }]] = await admin.query('SELECT @@transaction_isolation AS iso');
console.log(`Database: ${cfg.database}, isolation level ${iso}`);

try {
  await admin.query('ALTER TABLE User DROP INDEX uq_user_username');
  await measure(admin, 'Without UNIQUE (username): both sign up dana', 'dana');
  await admin.query('ALTER TABLE User ADD CONSTRAINT uq_user_username UNIQUE (username)');
  await measure(admin, 'With UNIQUE (username): both sign up dana', 'dana');
  await measure(admin, 'With UNIQUE (username), control: B signs up erin instead', 'erin');
} finally {
  if (!(await hasConstraint(admin))) {
    await admin.query('ALTER TABLE User ADD CONSTRAINT uq_user_username UNIQUE (username)');
  }
  await admin.query(`DELETE FROM User WHERE username IN ${TEST_NAMES}`);
  console.log(`\nuq_user_username restored: ${await hasConstraint(admin)}`);
  await admin.end();
}
