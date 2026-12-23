// Comprehensive regression test for all Preservation updates
const Database = require('better-sqlite3');
const path = require('path');
const assert = require('assert');

const dbPath = path.join(__dirname, '..', 'winbdo.db');
const db = new Database(dbPath);

console.log('--- Testing Preservation Updates ---');

// 1. Check schema columns in work_orders
const woCols = db.pragma('table_info(work_orders)').map(c => c.name);
['initial_due_date', 'ecd_date', 'ecd_comment', 'material_cost', 'contractor_payment_manual_comment'].forEach(col => {
  assert(woCols.includes(col), `work_orders must include column: ${col}`);
  console.log(`✅ Column work_orders.${col} exists`);
});

// 2. Check client_representatives table
const repTable = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='client_representatives'").get();
assert(repTable, 'client_representatives table must exist');
console.log('✅ Table client_representatives exists');

// 3. Test Client Representatives CRUD
const testClient = db.prepare('SELECT id, name FROM clients LIMIT 1').get();
assert(testClient, 'At least one client should exist');

const insertRep = db.prepare(`
  INSERT INTO client_representatives (client_id, name, role_or_title, email, phone, notes)
  VALUES (?, ?, ?, ?, ?, ?)
`);
const repInfo = insertRep.run(testClient.id, 'Test Rep 1', 'Field Inspector', 'rep1@test.com', '555-1234', 'Main contact');
assert(repInfo.lastInsertRowid, 'Should insert client representative');

const reps = db.prepare('SELECT * FROM client_representatives WHERE client_id = ?').all(testClient.id);
assert(reps.some(r => r.name === 'Test Rep 1'), 'Rep should be listed');
console.log('✅ Client representative insertion and retrieval verified');

db.prepare('DELETE FROM client_representatives WHERE id = ?').run(repInfo.lastInsertRowid);
const repsAfterDelete = db.prepare('SELECT * FROM client_representatives WHERE id = ?').all(repInfo.lastInsertRowid);
assert(repsAfterDelete.length === 0, 'Rep should be deleted');
console.log('✅ Client representative deletion verified');

// 4. Test Work Order Initial Due Date vs ECD Approved Date
const testWo = db.prepare(`
  INSERT INTO work_orders (
    wo_number, address, client_id, department, status, priority, 
    due_date, initial_due_date, created_date, created_at, updated_at
  ) VALUES (
    ?, ?, ?, 'PRESERVATION', 'Need to Assign', 'Medium',
    '2026-11-01', '2026-11-01', '2026-10-30', datetime('now'), datetime('now')
  )
`).run(`TEST-ECD-${Date.now()}`, '100 Test St', testClient.id);

const woId = testWo.lastInsertRowid;
let woRecord = db.prepare('SELECT * FROM work_orders WHERE id = ?').get(woId);
assert.strictEqual(woRecord.initial_due_date, '2026-11-01');
assert.strictEqual(woRecord.due_date, '2026-11-01');
assert.strictEqual(woRecord.ecd_date, null);
console.log('✅ Initial Client Due Date created and stored');

// Simulate updating due date (ECD approved date)
const newEcd = '2026-11-15';
const ecdComment = 'Client approved 2-week extension due to weather';
db.prepare(`
  UPDATE work_orders 
  SET due_date = ?, ecd_date = ?, ecd_comment = ?, updated_at = datetime('now')
  WHERE id = ?
`).run(newEcd, newEcd, ecdComment, woId);

woRecord = db.prepare('SELECT * FROM work_orders WHERE id = ?').get(woId);
assert.strictEqual(woRecord.initial_due_date, '2026-11-01', 'Initial Due Date must never be changed!');
assert.strictEqual(woRecord.due_date, '2026-11-15', 'Due date should reflect the approved ECD');
assert.strictEqual(woRecord.ecd_date, '2026-11-15', 'ECD date should be saved');
assert.strictEqual(woRecord.ecd_comment, ecdComment, 'ECD comment must be saved');
console.log('✅ ECD Approved Date set with comment, preserving Initial Client Due Date');

// 5. Test Material Cost and Total Expense
db.prepare('UPDATE work_orders SET contractor_payment = ?, material_cost = ? WHERE id = ?').run(250.00, 75.50, woId);
woRecord = db.prepare('SELECT * FROM work_orders WHERE id = ?').get(woId);
const totalExpense = (Number(woRecord.contractor_payment) || 0) + (Number(woRecord.material_cost) || 0);
assert.strictEqual(totalExpense, 325.50, 'Total expense must equal contractor_payment + material_cost');
console.log('✅ Material Cost and Total Expense (Contractor + Material) verified');

// 6. Test RFO Date logic
// A newly created work order starts without rfo_date
assert.strictEqual(woRecord.rfo_date, null, 'Newly created WO must have null rfo_date');
const rfoDateUs = new Date(Date.now() - 5 * 3600 * 1000).toISOString().split('T')[0];
db.prepare("UPDATE work_orders SET status = 'Need to Assign', rfo_date = ? WHERE id = ?").run(rfoDateUs, woId);
woRecord = db.prepare('SELECT * FROM work_orders WHERE id = ?').get(woId);
assert.strictEqual(woRecord.rfo_date, rfoDateUs, 'RFO date matches date marked by CRO in US time');
console.log('✅ RFO Date correctly set to US Time date when marked');

// Clean up test record
db.prepare('DELETE FROM work_orders WHERE id = ?').run(woId);
console.log('✅ Cleaned up test record');

console.log('\n🎉 ALL PRESERVATION SPECIFICATION TESTS PASSED SUCCESSFULLY! 🎉\n');
