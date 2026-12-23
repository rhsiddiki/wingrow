/**
 * Comprehensive verification of Point-in-Time Historical Status Reconstruction in Daily Reporting
 */
const Database = require('better-sqlite3');
const path = require('path');

const db = new Database(path.join(__dirname, '..', 'winbdo.db'));

console.log('--- Verifying Point-in-Time Historical Daily Reporting ---');

function getDailyReportData(targetDate, metricFilter = 'all') {
  const deptCondition = "(wo.department = ? OR (wo.department IS NULL AND ? = 'PRESERVATION'))";
  const deptParams = ['PRESERVATION', 'PRESERVATION'];
  const llcCondition = '';
  const llcParams = [];

  const effectiveStatusSubquery = `
    COALESCE(
      (
        SELECT h.new_status 
        FROM wo_history h 
        WHERE h.wo_id = wo.id 
          AND h.new_status IS NOT NULL 
          AND TRIM(h.new_status) != ''
          AND h.action NOT LIKE 'Payment Request Status%'
          AND h.new_status NOT IN ('APPROVED', 'PAID', 'QUEUED', 'PROCESSED', 'REJECTED')
          AND (date(h.created_at) <= ? OR date(h.created_at, '-5 hours') <= ?)
        ORDER BY h.id DESC 
        LIMIT 1
      ),
      wo.status
    )
  `;

  const dailyWorkOrdersCte = `
    WITH daily_work_orders AS (
      SELECT 
        wo.id,
        wo.wo_number,
        wo.address,
        wo.priority,
        wo.work_type,
        wo.invoice_amount,
        wo.in_field_submitted,
        wo.created_date,
        wo.created_at,
        wo.rfo_date,
        wo.due_date,
        wo.issue_type,
        wo.cancellation_status,
        wo.cancellation_reason,
        wo.client_id,
        wo.llc_id,
        wo.assigned_bdo_id,
        wo.assigned_cro_id,
        wo.department,
        ${effectiveStatusSubquery} as status
      FROM work_orders wo
      WHERE ${deptCondition}
        ${llcCondition}
        AND (date(wo.created_date) <= ? OR date(wo.created_at, '-5 hours') <= ? OR date(wo.created_at) <= ?)
    )
  `;

  const cteParams = [
    targetDate, targetDate,
    ...deptParams,
    ...llcParams,
    targetDate, targetDate, targetDate
  ];

  // 1. Non-submitted
  const nonSubmittedRes = db.prepare(`
    ${dailyWorkOrdersCte}
    SELECT COUNT(*) as count
    FROM daily_work_orders dwo
    WHERE dwo.status IN ('Not in Action', 'In Progress', 'Saved & Follow Up', 'Waiting For Conjunction', 'Need to Assign')
  `).get(...cteParams);

  // 2. Non-RFO
  const nonRfoRes = db.prepare(`
    ${dailyWorkOrdersCte}
    SELECT COUNT(*) as count
    FROM daily_work_orders dwo
    WHERE (
      dwo.status IN ('Pending RFO', 'In field Submission', 'In field Submitted')
      OR (
        (dwo.rfo_date IS NULL OR date(dwo.rfo_date) > ?)
        AND dwo.status NOT IN ('Paid & Closed', 'Closed', 'Cancelled')
      )
    )
  `).get(...cteParams, targetDate);

  // 3. Status counts
  const statusRows = db.prepare(`
    ${dailyWorkOrdersCte}
    SELECT dwo.status, COUNT(*) as count
    FROM daily_work_orders dwo
    GROUP BY dwo.status
  `).all(...cteParams);

  const statusCounts = {};
  for (const row of statusRows) {
    statusCounts[row.status] = row.count;
  }

  // 4. Work orders list
  let woFilterCondition = '';
  const woFilterParams = [...cteParams];

  if (metricFilter.startsWith('status:')) {
    woFilterCondition = 'AND dwo.status = ?';
    woFilterParams.push(metricFilter.slice(7));
  }

  const workOrders = db.prepare(`
    ${dailyWorkOrdersCte}
    SELECT 
      dwo.id,
      dwo.wo_number,
      dwo.status
    FROM daily_work_orders dwo
    WHERE 1=1 ${woFilterCondition}
    ORDER BY dwo.id DESC
  `).all(...woFilterParams);

  return {
    non_submitted: nonSubmittedRes.count,
    non_rfo: nonRfoRes.count,
    status_counts: statusCounts,
    work_orders: workOrders
  };
}

// TEST 1: Check WO #671 status on 2026-10-28 vs 2026-10-30
const report28 = getDailyReportData('2026-10-28', 'status:Pending RFO');
const wo671on28 = report28.work_orders.find(wo => wo.id === 671);
console.log('✅ WO #671 found in Pending RFO on 2026-10-28:', Boolean(wo671on28), wo671on28?.status);
if (!wo671on28 || wo671on28.status !== 'Pending RFO') {
  throw new Error('WO #671 should be Pending RFO on 2026-10-28!');
}

const report30 = getDailyReportData('2026-10-30', 'status:Need to Assign');
const wo671on30 = report30.work_orders.find(wo => wo.id === 671);
console.log('✅ WO #671 found in Need to Assign on 2026-10-30:', Boolean(wo671on30), wo671on30?.status);
if (!wo671on30 || wo671on30.status !== 'Need to Assign') {
  throw new Error('WO #671 should be Need to Assign on 2026-10-30!');
}

// TEST 2: Check status counts progression
console.log('\n--- Status Counts Progression ---');
console.log('2026-10-28 Pending RFO count:', report28.status_counts['Pending RFO']);
console.log('2026-10-30 Pending RFO count:', report30.status_counts['Pending RFO']);
console.log('2026-10-28 Need to Assign count:', report28.status_counts['Need to Assign']);
console.log('2026-10-30 Need to Assign count:', report30.status_counts['Need to Assign']);

if (report28.status_counts['Pending RFO'] <= report30.status_counts['Pending RFO']) {
  throw new Error('Pending RFO on Oct 28 should be higher than Oct 30 due to RFO transitions!');
}

if (report28.status_counts['Need to Assign'] >= report30.status_counts['Need to Assign']) {
  throw new Error('Need to Assign on Oct 30 should be higher than Oct 28 due to newly RFOed orders!');
}

console.log('\n🎉 ALL POINT-IN-TIME HISTORICAL RECONSTRUCTION TESTS PASSED! 🎉\n');
