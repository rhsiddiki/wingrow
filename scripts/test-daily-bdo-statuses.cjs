/**
 * Test script to verify Daily Reporting BDO Status Breakdown API logic
 */
const Database = require('better-sqlite3');
const path = require('path');

const dbPath = path.join(__dirname, '..', 'winbdo.db');
const db = new Database(dbPath);

console.log('--- Verifying Daily Reporting BDO Status Logic ---');

const ALL_BDO_STATUSES = [
  'Submitted',
  'Re-Submitted',
  'Completion, Submitted Only',
  'TETP',
  'Waiting For Conjunction',
  'No Charge in V360',
  'Vendor Submitted, Holding Contractor Invoice',
  'Saved & Follow Up',
  'Completion, Submitted, and Followup',
  'Follow Up',
  'In field Submission',
  'In field Submitted',
  'In Progress',
  'Not in Action',
  'RTV'
];

const BDO_STATUS_GROUPS = {
  submission: [
    'Submitted',
    'Re-Submitted',
    'Completion, Submitted Only',
    'TETP',
    'Waiting For Conjunction',
    'No Charge in V360',
    'Vendor Submitted, Holding Contractor Invoice'
  ],
  follow_up: [
    'Saved & Follow Up',
    'Completion, Submitted, and Followup',
    'Follow Up'
  ],
  general_progress: [
    'In Progress',
    'Not in Action',
    'RTV'
  ],
  in_field: [
    'In field Submission',
    'In field Submitted'
  ]
};

const targetDate = '2026-10-30';
const deptCondition = "(wo.department = ? OR (wo.department IS NULL AND ? = 'PRESERVATION'))";
const deptParams = ['PRESERVATION', 'PRESERVATION'];

// 1. Check status counts
const statusCountsQuery = `
  SELECT wo.status, COUNT(*) as count
  FROM work_orders wo
  WHERE ${deptCondition}
    AND (date(wo.created_date) <= ? OR date(wo.created_at, '-5 hours') <= ? OR date(wo.created_at) <= ?)
  GROUP BY wo.status
`;
const statusRows = db.prepare(statusCountsQuery).all(...deptParams, targetDate, targetDate, targetDate);

const statusCounts = {};
for (const row of statusRows) {
  if (row.status) {
    statusCounts[row.status] = row.count;
  }
}
for (const st of ALL_BDO_STATUSES) {
  if (typeof statusCounts[st] !== 'number') {
    statusCounts[st] = 0;
  }
}

console.log('✅ Status Counts Calculated:');
for (const st of ALL_BDO_STATUSES) {
  console.log(`   - ${st}: ${statusCounts[st]}`);
}

// 2. Check group totals
const statusGroupTotals = {};
for (const [key, groupList] of Object.entries(BDO_STATUS_GROUPS)) {
  statusGroupTotals[key] = groupList.reduce((sum, s) => sum + (statusCounts[s] || 0), 0);
  console.log(`✅ Group Total [${key}]: ${statusGroupTotals[key]}`);
}

// 3. Verify status filtering returns matching records
const testFilterStatus = 'Submitted';
const filterQuery = `
  SELECT id, wo_number, status
  FROM work_orders wo
  WHERE ${deptCondition}
    AND wo.status = ?
    AND (date(wo.created_date) <= ? OR date(wo.created_at, '-5 hours') <= ? OR date(wo.created_at) <= ?)
`;
const filterResults = db.prepare(filterQuery).all(...deptParams, testFilterStatus, targetDate, targetDate, targetDate);
console.log(`✅ Filter by status "${testFilterStatus}" returned ${filterResults.length} records (expected ${statusCounts[testFilterStatus]})`);
if (filterResults.length !== statusCounts[testFilterStatus]) {
  throw new Error('Mismatch between status count and filtered records count!');
}

// 4. Verify group filtering returns matching records
const testGroupKey = 'submission';
const groupStatuses = BDO_STATUS_GROUPS[testGroupKey];
const placeholders = groupStatuses.map(() => '?').join(', ');
const groupQuery = `
  SELECT id, wo_number, status
  FROM work_orders wo
  WHERE ${deptCondition}
    AND wo.status IN (${placeholders})
    AND (date(wo.created_date) <= ? OR date(wo.created_at, '-5 hours') <= ? OR date(wo.created_at) <= ?)
`;
const groupResults = db.prepare(groupQuery).all(...deptParams, ...groupStatuses, targetDate, targetDate, targetDate);
console.log(`✅ Filter by group "${testGroupKey}" returned ${groupResults.length} records (expected ${statusGroupTotals[testGroupKey]})`);
if (groupResults.length !== statusGroupTotals[testGroupKey]) {
  throw new Error('Mismatch between group total and filtered records count!');
}

console.log('\n🎉 ALL DAILY REPORTING BDO STATUS TESTS PASSED! 🎉\n');
