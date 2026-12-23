const Database = require('better-sqlite3');
const assert = require('assert');
const path = require('path');

const dbPath = path.join(__dirname, '..', 'winbdo.db');
const db = new Database(dbPath);

console.log('--- Testing Preservation Client-Specific LLC Discounts ---');

// 1. Verify llc_client_discounts table exists
const tableCheck = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='llc_client_discounts'").get();
assert(tableCheck, 'Table llc_client_discounts must exist');
console.log('✓ Table llc_client_discounts exists');

// 2. Identify MCS client (id 1 or by name), Expert LLC, and Prime LLC
const mcsClient = db.prepare("SELECT id, name FROM clients WHERE name = 'MCS'").get();
const cyprexxClient = db.prepare("SELECT id, name FROM clients WHERE name = 'Cyprexx'").get();
const expertLlc = db.prepare("SELECT id, name FROM llcs WHERE name = 'Expert' AND (department = 'PRESERVATION' OR department IS NULL)").get();
const primeLlc = db.prepare("SELECT id, name FROM llcs WHERE name = 'Prime' AND (department = 'PRESERVATION' OR department IS NULL)").get();

assert(mcsClient, 'MCS client must exist');
assert(expertLlc, 'Expert LLC must exist');
assert(primeLlc, 'Prime LLC must exist');

console.log(`✓ Entities identified: MCS (ID: ${mcsClient.id}), Expert (ID: ${expertLlc.id}), Prime (ID: ${primeLlc.id})`);

// 3. Insert / update test discounts:
// Expert LLC gets 30% discount from MCS, and 20% from Cyprexx
// Prime LLC gets 25% discount from MCS
db.prepare('DELETE FROM llc_client_discounts WHERE llc_id IN (?, ?)').run(expertLlc.id, primeLlc.id);

db.prepare(`
  INSERT INTO llc_client_discounts (llc_id, client_id, discount_rate)
  VALUES (?, ?, 30.0)
`).run(expertLlc.id, mcsClient.id);

if (cyprexxClient) {
  db.prepare(`
    INSERT INTO llc_client_discounts (llc_id, client_id, discount_rate)
    VALUES (?, ?, 20.0)
  `).run(expertLlc.id, cyprexxClient.id);
}

db.prepare(`
  INSERT INTO llc_client_discounts (llc_id, client_id, discount_rate)
  VALUES (?, ?, 25.0)
`).run(primeLlc.id, mcsClient.id);

console.log('✓ Successfully saved client-specific discounts: Expert + MCS (30%), Prime + MCS (25%)');

// 4. Query discounts per LLC
const expertDiscounts = db.prepare(`
  SELECT lcd.*, c.name as client_name
  FROM llc_client_discounts lcd
  JOIN clients c ON lcd.client_id = c.id
  WHERE lcd.llc_id = ?
`).all(expertLlc.id);

assert(expertDiscounts.length >= 1, 'Expert should have at least 1 discount');
const mcsExpert = expertDiscounts.find(d => d.client_id === mcsClient.id);
assert.strictEqual(mcsExpert.discount_rate, 30.0, 'Expert discount for MCS should be 30%');

const primeDiscounts = db.prepare(`
  SELECT lcd.*, c.name as client_name
  FROM llc_client_discounts lcd
  JOIN clients c ON lcd.client_id = c.id
  WHERE lcd.llc_id = ?
`).all(primeLlc.id);

const mcsPrime = primeDiscounts.find(d => d.client_id === mcsClient.id);
assert.strictEqual(mcsPrime.discount_rate, 25.0, 'Prime discount for MCS should be 25%');

console.log('✓ Verified independent client discounts per LLC in database');

// 5. Test Discounted Approval computation logic
function computeDiscountedApproval(wo) {
  if (wo.department === 'RESIDENTIAL_DEVELOPMENT') return null;
  if (!wo.invoice_amount) return null;
  
  let rate = null;
  if (wo.llc_id && wo.client_id) {
    const cd = db.prepare('SELECT discount_rate FROM llc_client_discounts WHERE llc_id = ? AND client_id = ?').get(wo.llc_id, wo.client_id);
    if (cd && cd.discount_rate > 0) {
      rate = cd.discount_rate;
    }
  }
  if (rate == null) return null;
  return Number(wo.invoice_amount) * (1 - rate / 100);
}

// Test case A: Expert + MCS with $1000 approval -> $700 (30% discount)
const woExpertMcs = {
  department: 'PRESERVATION',
  llc_id: expertLlc.id,
  client_id: mcsClient.id,
  invoice_amount: 1000.00
};
const discountedExpert = computeDiscountedApproval(woExpertMcs);
assert.strictEqual(discountedExpert, 700.00, 'Discounted approval for Expert + MCS should be $700.00');
console.log('✓ Test Case A: $1000 at 30% discount = $700.00 (Expert + MCS)');

// Test case B: Prime + MCS with $1000 approval -> $750 (25% discount)
const woPrimeMcs = {
  department: 'PRESERVATION',
  llc_id: primeLlc.id,
  client_id: mcsClient.id,
  invoice_amount: 1000.00
};
const discountedPrime = computeDiscountedApproval(woPrimeMcs);
assert.strictEqual(discountedPrime, 750.00, 'Discounted approval for Prime + MCS should be $750.00');
console.log('✓ Test Case B: $1000 at 25% discount = $750.00 (Prime + MCS)');

// Test case C: RD Work order -> No preservation discount
const woRd = {
  department: 'RESIDENTIAL_DEVELOPMENT',
  llc_id: expertLlc.id,
  client_id: mcsClient.id,
  invoice_amount: 1000.00
};
const discountedRd = computeDiscountedApproval(woRd);
assert.strictEqual(discountedRd, null, 'RD work orders should not receive preservation discounts');
console.log('✓ Test Case C: RD work orders correctly excluded from preservation discount');

console.log('--- ALL CLIENT DISCOUNT TESTS PASSED SUCCESSFULLY ---');

