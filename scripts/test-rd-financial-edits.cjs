// Run: node --test scripts/test-rd-financial-edits.cjs
// Uses isolated in-memory SQLite databases; never opens the application database.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const Database = require('better-sqlite3');
const root = path.resolve(__dirname, '..');

function loadTs(relative, overrides = {}) {
  const source = fs.readFileSync(path.join(root, relative), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const module = { exports: {} };
  const localRequire = name => {
    if (Object.hasOwn(overrides, name)) return overrides[name];
    if (name.startsWith('@/')) return loadTs(`src/${name.slice(2)}.ts`, overrides);
    return require(name);
  };
  new Function('require', 'module', 'exports', code)(localRequire, module, module.exports);
  return module.exports;
}
const service = loadTs('src/lib/rdFinancialEdits.ts', {
  '@/lib/notifications': { createNotification: () => {} },
});
const cro = { id: 1, name: 'Assigned CRO', role: 'CRO', department: 'RESIDENTIAL_DEVELOPMENT' };
const hod = { id: 2, name: 'RD HOD', role: 'HOD', department: 'RESIDENTIAL_DEVELOPMENT' };
const manager = { id: 3, name: 'RD Manager', role: 'MANAGER', department: 'RESIDENTIAL_DEVELOPMENT' };
const outsider = { ...cro, id: 4, name: 'Unassigned CRO' };
const input = { field_name: 'contractor_payment', proposed_amount: '125.50', reason: 'Correct final contractor invoice' };

const dbSource = ts.createSourceFile('db.ts', fs.readFileSync(path.join(root, 'src/lib/db.ts'), 'utf8'), ts.ScriptTarget.Latest, true);
let migration;
function visit(node) {
  if (ts.isCallExpression(node) && node.expression.getText(dbSource) === 'db.exec' && node.arguments[0]?.text?.includes('CREATE TABLE IF NOT EXISTS rd_financial_edit_requests')) migration = node.arguments[0].text;
  ts.forEachChild(node, visit);
}
visit(dbSource);
assert.ok(migration, 'Use the actual in-code migration');

function fixture(t) {
  const db = new Database(':memory:');
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT);
    INSERT INTO users VALUES (1, 'Assigned CRO'), (2, 'RD HOD'), (3, 'RD Manager'), (4, 'Unassigned CRO');
    CREATE TABLE llcs (id INTEGER PRIMARY KEY, team_id INTEGER);
    CREATE TABLE cro_team_members (team_id INTEGER, cro_id INTEGER);
    CREATE TABLE wo_cro_assignments (wo_id INTEGER, cro_id INTEGER);
    CREATE TABLE llc_cro_assignments (llc_id INTEGER, cro_id INTEGER);
    CREATE TABLE work_orders (id INTEGER PRIMARY KEY, wo_number TEXT, address TEXT, department TEXT,
      status TEXT, rd_stage TEXT, invoice_amount REAL, contractor_payment REAL, client_invoice_amount REAL,
      assigned_cro_id INTEGER, assigned_team_id INTEGER, llc_id INTEGER, submitted_at TEXT, updated_at TEXT);
    INSERT INTO work_orders VALUES (10, 'RD-10', 'Test address', 'RESIDENTIAL_DEVELOPMENT',
      'Closed', 'Closed', 500, 100, 450, 1, NULL, NULL, '2026-10-20 12:00:00', NULL);
    INSERT INTO work_orders VALUES (11, 'OTHER-11', 'Other department', 'PRESERVATION',
      'Closed', 'Closed', 500, 100, 450, 1, NULL, NULL, '2026-10-20 12:00:00', NULL);
    CREATE TABLE wo_history (id INTEGER PRIMARY KEY, wo_id INTEGER REFERENCES work_orders(id), user_id INTEGER REFERENCES users(id),
      action TEXT, old_status TEXT, new_status TEXT, details TEXT);
  `);
  db.exec(migration);
  db.exec(migration); // Startup migration must be idempotent.
  t.after(() => db.close());
  return db;
}
const expectError = (fn, status) => assert.throws(fn, e => e instanceof service.FinancialEditError && e.status === status);
const wo = db => db.prepare('SELECT * FROM work_orders WHERE id = 10').get();

test('request preserves amounts; approval applies only the exact field, keeps WO closed and audits both steps', t => {
  const db = fixture(t);
  const id = service.requestFinancialEdit(db, cro, 10, input);
  assert.equal(wo(db).contractor_payment, 100);
  assert.equal(service.listFinancialEdits(db, hod)[0].old_amount, 100);
  assert.equal(service.reviewFinancialEdit(db, hod, id, 'approve', 'Invoice verified'), 'APPROVED');
  assert.equal(wo(db).contractor_payment, 125.5);
  assert.equal(wo(db).invoice_amount, 500);
  assert.equal(wo(db).client_invoice_amount, 450);
  assert.equal(wo(db).status, 'Closed');
  assert.equal(wo(db).rd_stage, 'Closed');
  assert.equal(wo(db).submitted_at, '2026-10-20 12:00:00');
  const history = db.prepare('SELECT * FROM wo_history ORDER BY id').all();
  assert.equal(history.length, 2);
  assert.match(history[1].details, /100.00.*125.50.*Invoice verified/);
  assert.equal(service.listFinancialEdits(db, cro, 10, 'ALL')[0].reviewed_by_name, 'RD HOD');
  expectError(() => service.reviewFinancialEdit(db, hod, id, 'approve'), 409);
});

test('Approval Amount supports unset and zero, without altering client invoice or contractor payment', t => {
  const db = fixture(t);
  db.prepare('UPDATE work_orders SET invoice_amount = NULL WHERE id = 10').run();
  const id = service.requestFinancialEdit(db, cro, 10, { ...input, field_name: 'invoice_amount', proposed_amount: 0 });
  assert.equal(service.listFinancialEdits(db, cro)[0].old_amount, null);
  service.reviewFinancialEdit(db, manager, id, 'approve');
  assert.equal(wo(db).invoice_amount, 0);
  assert.equal(wo(db).contractor_payment, 100);
  assert.equal(wo(db).client_invoice_amount, 450);
});

test('reject and withdraw keep amounts unchanged and permit a new request', t => {
  const db = fixture(t);
  const id = service.requestFinancialEdit(db, cro, 10, input);
  expectError(() => service.requestFinancialEdit(db, cro, 10, input), 409);
  service.reviewFinancialEdit(db, manager, id, 'reject', 'Incorrect invoice');
  assert.equal(wo(db).contractor_payment, 100);
  const next = service.requestFinancialEdit(db, cro, 10, input);
  service.reviewFinancialEdit(db, cro, next, 'cancel');
  assert.equal(wo(db).contractor_payment, 100);
  assert.equal(service.listFinancialEdits(db, manager).length, 0);
  assert.equal(service.listFinancialEdits(db, cro, 10, 'ALL').length, 2);
});

test('department, requester and reviewer permissions are enforced', t => {
  const db = fixture(t);
  expectError(() => service.requestFinancialEdit(db, outsider, 10, input), 404);
  expectError(() => service.requestFinancialEdit(db, cro, 11, input), 404);
  expectError(() => service.requestFinancialEdit(db, hod, 10, input), 403);
  expectError(() => service.requestFinancialEdit(db, { ...cro, department: 'PRESERVATION' }, 10, input), 403);
  const id = service.requestFinancialEdit(db, cro, 10, input);
  expectError(() => service.reviewFinancialEdit(db, cro, id, 'approve'), 403);
  expectError(() => service.reviewFinancialEdit(db, { ...hod, department: 'COMMERCIAL' }, id, 'approve'), 403);
  expectError(() => service.reviewFinancialEdit(db, { ...manager, role: 'ACCOUNTS' }, id, 'approve'), 403);
  expectError(() => service.listFinancialEdits(db, { ...cro, role: 'BDO' }), 403);
  assert.deepEqual(service.listFinancialEdits(db, outsider), []);
  db.prepare('INSERT INTO wo_cro_assignments VALUES (10, 4)').run();
  expectError(() => service.reviewFinancialEdit(db, outsider, id, 'cancel'), 403);
  service.reviewFinancialEdit(db, { ...manager, role: 'BDO_MANAGER' }, id, 'approve');
});

test('all existing CRO assignment paths grant access; non-RD records remain excluded', t => {
  const db = fixture(t);
  const id = service.requestFinancialEdit(db, cro, 10, input);
  db.prepare('UPDATE work_orders SET assigned_cro_id = NULL WHERE id = 10').run();
  const paths = [
    ['INSERT INTO wo_cro_assignments VALUES (10, 1)', 'DELETE FROM wo_cro_assignments'],
    ['INSERT INTO llcs VALUES (20, NULL); UPDATE work_orders SET llc_id = 20 WHERE id = 10; INSERT INTO llc_cro_assignments VALUES (20, 1)', 'DELETE FROM llc_cro_assignments'],
    ['UPDATE work_orders SET assigned_team_id = 30 WHERE id = 10; INSERT INTO cro_team_members VALUES (30, 1)', 'DELETE FROM cro_team_members'],
    ['UPDATE llcs SET team_id = 40 WHERE id = 20; INSERT INTO cro_team_members VALUES (40, 1)', 'DELETE FROM cro_team_members'],
  ];
  for (const [setup, cleanup] of paths) {
    db.exec(setup);
    assert.equal(service.listFinancialEdits(db, cro)[0].id, id);
    db.exec(cleanup);
    assert.equal(service.listFinancialEdits(db, cro).length, 0);
  }
  service.reviewFinancialEdit(db, { ...hod, role: 'SUPER_ADMIN', department: 'ALL' }, id, 'approve');
});

test('validates fields, money, reason and closed status', t => {
  const db = fixture(t);
  for (const amount of [-1, '', ' ', null, true, [], {}, 'NaN', 'Infinity', Infinity, '1.001', '1e3', '999999999999999999999']) {
    expectError(() => service.requestFinancialEdit(db, cro, 10, { ...input, proposed_amount: amount }), 400);
  }
  for (const field of ['status', '__proto__', 'constructor', 'contractor_payment = 0', null]) {
    expectError(() => service.requestFinancialEdit(db, cro, 10, { ...input, field_name: field }), 400);
  }
  expectError(() => service.requestFinancialEdit(db, cro, 10, { ...input, reason: ' ' }), 400);
  expectError(() => service.requestFinancialEdit(db, cro, 10, { ...input, reason: 'x'.repeat(2001) }), 400);
  expectError(() => service.requestFinancialEdit(db, cro, 10, { ...input, proposed_amount: 100 }), 400);
  db.prepare("UPDATE work_orders SET status = 'RFO', rd_stage = 'RFO' WHERE id = 10").run();
  expectError(() => service.requestFinancialEdit(db, cro, 10, input), 409);
});

test('Invoiced Amount to Client supports CRO request and HOD/Manager approval without altering Approval Amount or Contractor Payment', t => {
  const db = fixture(t);
  const id = service.requestFinancialEdit(db, cro, 10, {
    field_name: 'client_invoice_amount',
    proposed_amount: '612.75',
    reason: 'Additional client-approved change order',
  });
  assert.equal(wo(db).client_invoice_amount, 450);
  assert.equal(service.listFinancialEdits(db, hod)[0].old_amount, 450);
  service.reviewFinancialEdit(db, manager, id, 'approve', 'Confirmed against client invoice');
  assert.equal(wo(db).client_invoice_amount, 612.75);
  assert.equal(wo(db).invoice_amount, 500);
  assert.equal(wo(db).contractor_payment, 100);
  assert.equal(wo(db).status, 'Closed');
  assert.equal(wo(db).rd_stage, 'Closed');
});

test('stale amounts and reopened work orders cannot be approved', t => {
  const db = fixture(t);
  const id = service.requestFinancialEdit(db, cro, 10, input);
  db.prepare('UPDATE work_orders SET contractor_payment = 110 WHERE id = 10').run();
  expectError(() => service.reviewFinancialEdit(db, hod, id, 'approve'), 409);
  assert.equal(wo(db).contractor_payment, 110);
  assert.equal(service.listFinancialEdits(db, hod)[0].status, 'PENDING');
  db.prepare("UPDATE work_orders SET status = 'RFO', rd_stage = 'RFO' WHERE id = 10").run();
  expectError(() => service.reviewFinancialEdit(db, hod, id, 'approve'), 409);
  service.reviewFinancialEdit(db, hod, id, 'reject');
});

test('audit failure rolls back approval, amount change and request creation atomically', t => {
  const db = fixture(t);
  const id = service.requestFinancialEdit(db, cro, 10, input);
  db.exec("CREATE TRIGGER fail_audit BEFORE INSERT ON wo_history BEGIN SELECT RAISE(ABORT, 'audit failed'); END");
  assert.throws(() => service.reviewFinancialEdit(db, hod, id, 'approve'), /audit failed/);
  assert.equal(wo(db).contractor_payment, 100);
  assert.equal(service.listFinancialEdits(db, hod)[0].status, 'PENDING');
  assert.throws(() => service.requestFinancialEdit(db, cro, 10, { ...input, field_name: 'invoice_amount' }), /audit failed/);
  assert.equal(service.listFinancialEdits(db, hod).length, 1);
});

test('API rejects unauthenticated, malformed and invalid requests, and exposes request/review flow', async t => {
  const db = fixture(t);
  let user = null;
  const route = loadTs('src/app/api/rd/financial-edits/route.ts', {
    '@/lib/auth': { getAuthUser: async () => user }, '@/lib/db': { getDb: () => db }, '@/lib/rdFinancialEdits': service,
  });
  const post = body => route.POST(new Request('http://localhost/api/rd/financial-edits', { method: 'POST', body: JSON.stringify(body) }));
  assert.equal((await post({})).status, 401);
  user = cro;
  assert.equal((await post(null)).status, 400);
  assert.equal((await post({ action: 'request', wo_id: true, ...input })).status, 400);
  assert.equal((await route.POST(new Request('http://localhost', { method: 'POST', body: '{' }))).status, 400);
  const response = await post({ action: 'request', wo_id: 10, ...input });
  assert.equal(response.status, 201);
  const { id } = await response.json();
  assert.equal((await post({ action: 'approve', request_id: id })).status, 403);
  user = manager;
  assert.equal((await post({ action: 'approve', request_id: id })).status, 200);
  const { NextRequest } = require('next/server');
  const get = await route.GET(new NextRequest('http://localhost/api/rd/financial-edits?wo_id=10'));
  const result = await get.json();
  assert.equal(get.status, 200);
  assert.equal(result.requests[0].status, 'APPROVED');
  assert.equal(result.workOrder.contractor_payment, 125.5);
  assert.equal(result.isClosed, true);
  assert.equal((await route.GET(new NextRequest('http://localhost/api/rd/financial-edits?status=unknown'))).status, 400);
});

// Exercise the component's rendered controls and handlers with a small hook harness.
// Network responses are fixtures; server authorization is covered by the SQLite/API tests above.
function uiHarness(user, requestRows = [], withWorkOrder = true) {
  let slots = [], cursor = 0, effects = [], tree, updates = 0;
  const calls = [];
  const controls = { failSave: false };
  const props = { currentUser: user, onUpdate: () => { updates++; }, ...(withWorkOrder ? { workOrder: { id: 10, status: 'Closed', rd_stage: 'Closed', department: 'RESIDENTIAL_DEVELOPMENT' } } : {}) };
  const hooks = {
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
      return [slots[index], value => { slots[index] = typeof value === 'function' ? value(slots[index]) : value; }];
    },
    useEffect(callback, deps) {
      const index = cursor++;
      const previous = slots[index];
      if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) {
        previous?.cleanup?.();
        slots[index] = { deps };
        effects.push(() => { slots[index].cleanup = callback(); });
      }
    },
  };
  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    calls.push({ url, options });
    if (options?.method === 'POST') return { ok: !controls.failSave, json: async () => controls.failSave ? { error: 'Review conflict' } : { success: true } };
    return { ok: true, json: async () => ({ requests: requestRows, workOrder: { invoice_amount: 500, contractor_payment: 100, client_invoice_amount: 450 }, isClosed: true }) };
  };
  const component = loadTs('src/components/RdFinancialEditRequests.tsx', {
    react: hooks, 'next/link': { __esModule: true, default: 'a' },
  }).default;
  const render = () => { cursor = 0; tree = component(props); const pending = effects; effects = []; pending.forEach(run => run()); };
  const flush = async () => { for (let i = 0; i < 8; i++) { await Promise.resolve(); render(); } };
  const walk = node => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(walk) : [node, ...walk(node.props?.children)];
  const label = node => typeof node === 'string' || typeof node === 'number' ? String(node) : Array.isArray(node) ? node.map(label).join('') : node?.props ? label(node.props.children) : '';
  const find = predicate => { const node = walk(tree).find(predicate); assert.ok(node, 'Control exists'); return node; };
  const click = async text => { const button = find(n => n.type === 'button' && label(n) === text); assert.ok(!button.props.disabled); await button.props.onClick(); await flush(); };
  const change = async (id, value) => { find(n => n.props?.id === id).props.onChange({ target: { value } }); await flush(); };
  const cleanup = () => { for (const slot of slots) slot?.cleanup?.(); global.fetch = originalFetch; };
  render();
  return { flush, find, click, change, calls, controls, cleanup, text: () => label(tree), get updates() { return updates; } };
}

test('CRO interface submits exact field, amount and reason, and retains form on failure', async t => {
  const ui = uiHarness(cro);
  t.after(ui.cleanup);
  await ui.flush();
  await ui.click('Request Financial Correction');
  assert.match(ui.text(), /Current amount: \$100.00/);
  await ui.change('financial-field-10', 'invoice_amount');
  assert.match(ui.text(), /Current amount: \$500.00/);
  await ui.change('financial-amount-10', '0');
  await ui.change('financial-reason-10', 'Client withdrew approval');
  ui.controls.failSave = true;
  ui.find(n => n.type === 'form').props.onSubmit({ preventDefault() {} });
  await ui.flush();
  assert.match(ui.text(), /Review conflict/);
  assert.equal(ui.find(n => n.props?.id === 'financial-amount-10').props.value, '0');
  assert.equal(ui.updates, 0);
  ui.controls.failSave = false;
  ui.find(n => n.type === 'form').props.onSubmit({ preventDefault() {} });
  await ui.flush();
  const payload = JSON.parse(ui.calls.filter(c => c.options?.method === 'POST').at(-1).options.body);
  assert.deepEqual(payload, { action: 'request', wo_id: 10, field_name: 'invoice_amount', proposed_amount: '0', reason: 'Client withdrew approval' });
  assert.equal(ui.updates, 1);
  assert.match(ui.text(), /amount will change only after approval/);
});

test('review queue displays old/new amounts, requester and UTC-5 time and submits review note', async t => {
  const row = { id: 9, wo_id: 10, wo_number: 'RD-10', address: 'Test address', field_name: 'contractor_payment', old_amount: 100, proposed_amount: 125.5, reason: 'Correct invoice', requested_by_id: 1, requested_by_name: 'Assigned CRO', status: 'PENDING', created_at: '2026-10-27 12:00:00' };
  const ui = uiHarness(hod, [row], false);
  t.after(ui.cleanup);
  await ui.flush();
  assert.match(ui.text(), /\$100.00 → \$125.50/);
  assert.match(ui.text(), /Assigned CRO/);
  assert.match(ui.text(), /7:00 AM \(US \/ UTC-5\)/);
  await ui.change('financial-review-queue-9', 'Invoice verified');
  await ui.click('Approve & Apply $125.50');
  const payload = JSON.parse(ui.calls.find(c => c.options?.method === 'POST').options.body);
  assert.deepEqual(payload, { action: 'approve', request_id: 9, review_notes: 'Invoice verified' });
  assert.equal(ui.updates, 1);
  assert.match(ui.text(), /work order remains closed/);
});
