// Run: node scripts/test-wo-contractors.cjs (isolated SQLite, no application DB).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const Database = require('better-sqlite3');
const root = path.resolve(__dirname, '..');
const compile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
function load(file, overrides = {}) {
  const module = { exports: {} };
  new Function('require', 'module', 'exports', compile(fs.readFileSync(path.join(root, file), 'utf8')))(name => overrides[name] || require(name), module, module.exports);
  return module.exports;
}
const normalization = load('src/lib/woContractors.ts');
const dbSource = ts.createSourceFile('db.ts', fs.readFileSync(path.join(root, 'src/lib/db.ts'), 'utf8'), ts.ScriptTarget.Latest, true);
const persistenceSource = dbSource.statements.filter(n => ts.isFunctionDeclaration(n) && ['setWoContractors', 'getWoContractors'].includes(n.name?.text)).map(n => n.getText(dbSource)).join('\n');

function fixture(t) {
  const db = new Database(':memory:');
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE work_orders (id INTEGER PRIMARY KEY, status TEXT, department TEXT, rd_stage TEXT, vendor_name TEXT,
      vendor_phone TEXT, vendor_got_resident_info INTEGER, updated_at TEXT, assigned_cro_id INTEGER,
      assigned_team_id INTEGER, llc_id INTEGER, resident_name TEXT, resident_phone TEXT, resident_notes TEXT,
      resident_status TEXT, scheduled_date TEXT, scheduled_time TEXT);
    INSERT INTO work_orders (id, status, department, rd_stage, vendor_name, vendor_phone) VALUES
      (1, 'Imported', 'RESIDENTIAL_DEVELOPMENT', 'Imported', 'Existing Crew', '555-0000');
    CREATE TABLE rd_contractors (id INTEGER PRIMARY KEY, payment_method TEXT, payment_details TEXT);
    INSERT INTO rd_contractors VALUES (7, 'Check', NULL);
    CREATE TABLE wo_contractors (id INTEGER PRIMARY KEY, wo_id INTEGER REFERENCES work_orders(id), contractor_id INTEGER REFERENCES rd_contractors(id),
      name TEXT, trade TEXT, phone TEXT, email TEXT, notes TEXT, is_primary INTEGER, role TEXT);
    INSERT INTO wo_contractors (wo_id, name, phone, is_primary) VALUES (1, 'Existing Crew', '555-0000', 1);
    CREATE TABLE rd_stage_revert_requests (id INTEGER, wo_id INTEGER, status TEXT, current_stage TEXT, target_stage TEXT);
    CREATE TABLE wo_history (id INTEGER PRIMARY KEY, wo_id INTEGER, user_id INTEGER, action TEXT, old_status TEXT, new_status TEXT, details TEXT);
  `);
  const dbExports = { getDb: () => db };
  new Function('exports', 'getDb', 'normalizeWoContractors', compile(persistenceSource))(dbExports, () => db, normalization.normalizeWoContractors);
  const timezone = load('src/lib/timezone.ts');
  const overrides = {
    '@/lib/db': dbExports,
    '@/lib/woContractors': normalization,
    '@/lib/auth': { getAuthUser: async () => ({ id: 1, name: 'Admin', role: 'SUPER_ADMIN' }), isAdmin: () => true },
    '@/lib/timezone': timezone,
  };
  const assignmentsRoute = load('src/app/api/work-orders/[id]/contractors/route.ts', overrides);
  const pipelineRoute = load('src/app/api/work-orders/[id]/route.ts', overrides);
  const context = { params: Promise.resolve({ id: '1' }) };
  const request = (body, method) => new Request('http://localhost/api/work-orders/1', { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
  const post = body => assignmentsRoute.POST(request(body, 'POST'), context);
  const step = (name, body) => pipelineRoute.PUT(request({ action: 'rd_pipeline_step', step: name, ...body }, 'PUT'), context);
  t.after(() => db.close());
  return { db, post, step, ...dbExports };
}
const frontendCrew = { contractor_id: 7, contractor_name: '  Saved Crew  ', contractor_phone: ' 555-0100 ', trade: ' Plumbing ', is_primary: 1 };

test('database persistence accepts frontend aliases: reproduces the former undefined trim failure', t => {
  const f = fixture(t);
  f.setWoContractors(1, [frontendCrew]);
  const crew = f.getWoContractors(1)[0];
  assert.equal(crew.name, 'Saved Crew');
  assert.equal(crew.phone, '555-0100');
  assert.equal(crew.contractor_id, 7);
  assert.equal(crew.trade, 'Plumbing');
  assert.equal(f.db.prepare('SELECT vendor_name FROM work_orders WHERE id = 1').get().vendor_name, 'Saved Crew');
});

test('pipeline assign_vendor accepts mixed UI/backend names, saves both crews and audit history', async t => {
  const f = fixture(t);
  const response = await f.step('assign_vendor', { contractors: [frontendCrew, { name: 'Manual Crew', phone: null, is_primary: 0 }] });
  assert.equal(response.status, 200);
  assert.deepEqual(f.getWoContractors(1).map(c => c.name), ['Saved Crew', 'Manual Crew']);
  const wo = f.db.prepare('SELECT * FROM work_orders WHERE id = 1').get();
  assert.equal(wo.vendor_name, 'Saved Crew, Manual Crew');
  assert.equal(wo.vendor_phone, '555-0100');
  assert.equal(wo.status, 'Assigned');
  assert.equal(wo.rd_stage, 'Assigned');
  assert.match(f.db.prepare('SELECT details FROM wo_history').get().details, /Saved Crew, Manual Crew/);
});

test('pipeline scheduling accepts the same contractor aliases', async t => {
  const f = fixture(t);
  const response = await f.step('confirm_resident_schedule', { contractors: [frontendCrew], resident_notes: 'Access confirmed' });
  assert.equal(response.status, 200);
  assert.equal(f.getWoContractors(1)[0].name, 'Saved Crew');
  assert.equal(f.db.prepare('SELECT status FROM work_orders WHERE id = 1').get().status, 'Scheduled');
});

test('contractor endpoint returns UI aliases and preserves mixed saved/manual assignments', async t => {
  const f = fixture(t);
  const response = await f.post({ contractors: [frontendCrew, { name: 'Manual Crew' }] });
  assert.equal(response.status, 200);
  const { contractors } = await response.json();
  assert.equal(contractors[0].contractor_name, 'Saved Crew');
  assert.equal(contractors[0].contractor_phone, '555-0100');
  assert.equal(contractors[1].contractor_name, 'Manual Crew');
  assert.equal(contractors[1].contractor_phone, null);
});

test('invalid lists and malformed entries return 400 without deleting existing assignments or advancing stages', async t => {
  const f = fixture(t);
  for (const contractors of [null, {}, [null], [{}], [{ name: ' ' }], [{ contractor_name: 123 }], [frontendCrew, { name: 'Bad phone', phone: 123 }]]) {
    const post = await f.post({ contractors });
    assert.equal(post.status, 400);
    const step = await f.step('assign_vendor', { contractors });
    assert.equal(step.status, 400);
    assert.equal(f.getWoContractors(1)[0].name, 'Existing Crew');
    assert.equal(f.db.prepare('SELECT status FROM work_orders WHERE id = 1').get().status, 'Imported');
  }
  assert.equal((await f.post({})).status, 400);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS count FROM wo_history').get().count, 0);
  assert.throws(() => f.setWoContractors(1, [frontendCrew, {}]), normalization.ContractorValidationError);
  assert.equal(f.getWoContractors(1)[0].name, 'Existing Crew');
});

test('legacy vendor-only assignment and explicit empty assignment list still work', async t => {
  const f = fixture(t);
  assert.equal((await f.step('assign_vendor', { vendor_name: ' Legacy Crew ', vendor_phone: ' 555-0199 ' })).status, 200);
  assert.equal(f.getWoContractors(1)[0].name, 'Legacy Crew');
  assert.equal((await f.post({ contractors: [] })).status, 200);
  assert.equal(f.getWoContractors(1).length, 0);
});
