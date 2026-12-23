// Run: node scripts/test-payment-session.cjs (no application database or emails).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const Database = require('better-sqlite3');
const { NextRequest } = require('next/server');
const root = path.resolve(__dirname, '..');
const compile = source => ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
} }).outputText;
function load(file, overrides = {}) {
  const module = { exports: {} };
  new Function('require', 'module', 'exports', compile(fs.readFileSync(path.join(root, file), 'utf8')))(
    name => overrides[name] || require(name), module, module.exports);
  return module.exports;
}
const user = { id: 1, name: 'Test CRO', email: 'cro@example.test', role: 'CRO', department: 'RESIDENTIAL_DEVELOPMENT' };

async function fixture(t) {
  const jose = await import('jose');
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY);
    INSERT INTO users VALUES (1);
    CREATE TABLE work_orders (id INTEGER PRIMARY KEY, wo_number TEXT, address TEXT, status TEXT, department TEXT, is_issue INTEGER);
    INSERT INTO work_orders VALUES (1, 'TEST-RD', 'Test address', 'In progress', 'RESIDENTIAL_DEVELOPMENT', 0);
    CREATE TABLE payment_requests (id INTEGER PRIMARY KEY, wo_id INTEGER REFERENCES work_orders(id), requested_by_id INTEGER REFERENCES users(id),
      category TEXT, amount REAL, payee_type TEXT, payee_name TEXT, payment_method TEXT, payment_details TEXT, notes TEXT, status TEXT);
    CREATE TABLE wo_history (wo_id INTEGER, user_id INTEGER, action TEXT, old_status TEXT, new_status TEXT, details TEXT);
    CREATE TABLE wo_comments (wo_id INTEGER, user_id INTEGER, comment TEXT, type TEXT);
  `);
  t.after(() => db.close());
  const dbExports = { getDb: () => db };
  const source = ts.createSourceFile('db.ts', fs.readFileSync(path.join(root, 'src/lib/db.ts'), 'utf8'), ts.ScriptTarget.Latest, true);
  const createPayment = source.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'createPaymentRequest');
  new Function('exports', 'getDb', compile(createPayment.getText(source)))(dbExports, () => db);
  const auth = load('src/lib/auth.ts', {
    jose, './db': dbExports,
    'next/headers': { cookies: async () => { throw new Error('Use request cookies in this test'); } },
  });
  const { middleware } = load('src/middleware.ts', { jose });
  const route = load('src/app/api/payments/route.ts', { '@/lib/auth': auth, '@/lib/db': dbExports });
  const submit = async token => {
    const request = new NextRequest('http://localhost/api/payments', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { cookie: `auth_token=${token}` } : {}) },
      body: JSON.stringify({ wo_id: 1, category: 'Final Payment', amount: 500, payee_name: 'Test Crew', payee_role: 'Contractor',
        payment_method: 'Zelle', payment_details: 'crew@example.test', notes: 'Completion Payment' }),
    });
    const guard = await middleware(request);
    if (guard.status !== 200) return guard;
    return route.POST(request);
  };
  return { db, auth, jose, submit };
}

test('valid Residential CRO session queues the final payment and records its requester', async t => {
  const f = await fixture(t);
  const response = await f.submit(await f.auth.signToken(user));
  assert.equal(response.status, 201);
  const payment = (await response.json()).request;
  assert.equal(payment.requested_by_id, user.id);
  assert.equal(payment.status, 'QUEUED');
  assert.equal(payment.amount, 500);
  assert.equal(payment.payment_method, 'Zelle');
  assert.equal(f.db.prepare('SELECT COUNT(*) AS count FROM wo_history').get().count, 1);
});

test('missing, invalid and expired sessions create nothing; a fresh session allows one explicit retry', async t => {
  const f = await fixture(t);
  const secret = new TextEncoder().encode(process.env.JWT_SECRET || 'winbdo-secret-key-change-in-production-2026');
  const expired = await new f.jose.SignJWT(user).setProtectedHeader({ alg: 'HS256' }).setExpirationTime(1).sign(secret);
  for (const token of [undefined, 'invalid-token', expired]) {
    const response = await f.submit(token);
    assert.equal(response.status, 401);
    assert.equal(f.db.prepare('SELECT COUNT(*) AS count FROM payment_requests').get().count, 0);
    assert.equal(f.db.prepare('SELECT COUNT(*) AS count FROM wo_history').get().count, 0);
  }
  assert.equal((await f.submit(await f.auth.signToken(user))).status, 201);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS count FROM payment_requests').get().count, 1);
});

function descendants(node) {
  if (!node || typeof node !== 'object') return [];
  const children = node.props?.children;
  return [node, ...[children].flat().flatMap(descendants)];
}

test('recovery checks the original account without submitting a payment', async t => {
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; });
  for (const scenario of ['expired', 'different-user', 'same-user', 'network-error']) {
    const states = [];
    let recovered = false;
    const Component = load('src/components/PaymentSessionRecovery.tsx', {
      react: { useState: initial => [initial, value => states.push(value)] },
    }).default;
    global.fetch = async (url, options) => {
      assert.equal(url, '/api/auth/me');
      assert.equal(options.cache, 'no-store');
      assert.equal(options.credentials, 'same-origin');
      if (scenario === 'network-error') throw new Error('Offline');
      return Response.json({ user: { id: scenario === 'same-user' ? 1 : 2 } }, { status: scenario === 'expired' ? 401 : 200 });
    };
    const nodes = descendants(Component({ userId: 1, onRecovered: () => { recovered = true; } }));
    const link = nodes.find(n => n.type === 'a');
    assert.equal(link.props.href, '/login');
    assert.equal(link.props.target, '_blank');
    await nodes.find(n => n.type === 'button').props.onClick();
    assert.equal(recovered, scenario === 'same-user');
    assert.equal(states.at(-1), false);
    if (scenario !== 'same-user') assert.ok(states.some(value => typeof value === 'string' && value.length > 0));
  }
});
