import { getDb, addEmailLog, updatePaymentRequest, PaymentRequest } from './db';
import { insertWoCommentWithPpwSync } from './ppwAutomationService';

export type ProcessResult = {
  success: boolean;
  batchId?: string;
  processedCount: number;
  totalAmount: number;
  investorEmail?: string;
  senderEmail?: string;
  error?: string;
};

/**
 * Format currency to USD string
 */
function formatUsd(amount: number): string {
  return '$' + amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * Sanitize email domain fallback
 */
function getFallbackDomain(name: string): string {
  const clean = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  return clean ? `${clean}.com` : 'winbridgebd.com';
}

/**
 * Process a single payment request:
 * - Updates request status to PROCESSED
 * - Generates & logs separate notification emails to LLC Investor/Owner and Account & Compliance team
 * - Logs audit into work order comments and history
 */
export async function processSinglePaymentRequest(requestId: number, userId: number): Promise<ProcessResult> {
  const db = getDb();
  
  const req = db.prepare(`
    SELECT pr.*, 
           wo.wo_number, 
           wo.address as wo_address, 
           wo.department,
           c.name as client_name, 
           l.id as llc_id,
           l.name as llc_name,
           l.owner_name as llc_owner_name,
           l.owner_email as llc_owner_email,
           l.llc_email,
           u.name as requested_by_name
    FROM payment_requests pr
    JOIN work_orders wo ON pr.wo_id = wo.id
    LEFT JOIN clients c ON wo.client_id = c.id
    LEFT JOIN llcs l ON wo.llc_id = l.id
    JOIN users u ON pr.requested_by_id = u.id
    WHERE pr.id = ?
  `).get(requestId) as any;

  if (!req) {
    return { success: false, processedCount: 0, totalAmount: 0, error: 'Payment request not found' };
  }

  const user = db.prepare('SELECT id, name, role FROM users WHERE id = ?').get(userId) as any;
  const userName = user?.name || 'Operations Officer';

  const llcName = req.llc_name || 'Operating LLC';
  const fallbackDomain = getFallbackDomain(llcName);
  const senderEmail = req.llc_email || `dispatch@${fallbackDomain}`;
  const investorEmail = req.llc_owner_email || `investors@${fallbackDomain}`;
  const ownerName = req.llc_owner_name || 'LLC Investor / Owner';
  const accountsEmail = 'accounts@winops.com';

  const subjectInvestor = `[Payment Request - ${req.category}] WO #${req.wo_number} - ${req.wo_address} (${formatUsd(req.amount)})`;
  const subjectAccounts = `[Account & Compliance Payment Request] WO #${req.wo_number} - ${req.payee_name} (${formatUsd(req.amount)})`;

  const bodyTextInvestor = `
============================================================
WINBRIDGE OPERATIONS — PAYMENT DISBURSEMENT NOTIFICATION
============================================================

Dear ${ownerName},

This is an automated notification regarding a payment request submitted for your operating entity:
LLC: ${llcName}
Property Address: ${req.wo_address}
Work Order Number: ${req.wo_number}
Client: ${req.client_name || 'N/A'}

PAYMENT DETAILS:
------------------------------------------------------------
• Payment Category: ${req.category}
• Amount: ${formatUsd(req.amount)}
• Payee: ${req.payee_name} (${req.payee_type})
• Payment Method: ${req.payment_method || 'Standard Direct Deposit / Zelle'}
• Payment Details: ${req.payment_details || 'On file with compliance'}
• Reason / Notes: ${req.notes || 'Field work order execution & services'}
• Requested By: ${req.requested_by_name}
• Processed By: ${userName}
• Date: ${new Date().toISOString().replace('T', ' ').substring(0, 19)} (UTC - 5)

This payment request has been forwarded to the Account & Compliance department for ledger verification and release.

Sincerely,
${llcName} Operations Team
Sender: ${senderEmail}
`.trim();

  const bodyTextAccounts = `
============================================================
WINBRIDGE ACCOUNTING & COMPLIANCE — INCOMING PAYMENT REQUEST
============================================================

ATTN: Accounting & Compliance Department

A payment disbursement request has been processed and queued for audit & payout:

WORK ORDER INFO:
------------------------------------------------------------
• WO Number: ${req.wo_number}
• Department: ${req.department || 'RESIDENTIAL_DEVELOPMENT'}
• Address: ${req.wo_address}
• Operating LLC: ${llcName}
• Investor / Owner: ${ownerName} (${investorEmail})

DISBURSEMENT BREAKDOWN:
------------------------------------------------------------
• Category: ${req.category}
• Amount: ${formatUsd(req.amount)}
• Payee Name: ${req.payee_name}
• Payee Type: ${req.payee_type}
• Payment Method: ${req.payment_method || 'Zelle / ACH'}
• Payment Account / Details: ${req.payment_details || 'N/A'}
• Field Notes: ${req.notes || 'None'}
• Submitted By: ${req.requested_by_name}
• Processed By: ${userName}

Please review in the WinGrow Accounting & Compliance portal and execute disbursement.
`.trim();

  // Log emails into email_logs
  addEmailLog({
    wo_id: req.wo_id,
    sender_email: senderEmail,
    recipient_email: investorEmail,
    cc_email: accountsEmail,
    subject: subjectInvestor,
    body_text: bodyTextInvestor,
    status: 'SENT'
  });

  addEmailLog({
    wo_id: req.wo_id,
    sender_email: senderEmail,
    recipient_email: accountsEmail,
    subject: subjectAccounts,
    body_text: bodyTextAccounts,
    status: 'SENT'
  });

  // Update payment request
  updatePaymentRequest(requestId, {
    status: 'PROCESSED',
    processed_by_id: userId,
    email_sent: 1,
    email_sent_at: new Date().toISOString(),
    email_recipient: investorEmail
  });

  // Log comment on work order
  insertWoCommentWithPpwSync(db, {
    woId: req.wo_id,
    userId,
    comment: `💳 [Payment Request Processed]: ${req.category} for ${formatUsd(req.amount)} to ${req.payee_name} (${req.payment_method || 'Zelle/ACH'}). Sent notification to Investor (${investorEmail}) and Account & Compliance (${accountsEmail}).`,
    type: 'general',
  });

  // Log history
  db.prepare(`
    INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    req.wo_id,
    userId,
    'Payment Request Processed',
    'QUEUED',
    'PROCESSED',
    `Payment request of ${formatUsd(req.amount)} (${req.category}) processed by ${userName}. Investor email dispatched to ${investorEmail}.`
  );

  return {
    success: true,
    processedCount: 1,
    totalAmount: req.amount,
    investorEmail,
    senderEmail
  };
}

/**
 * Process a batch of payment requests:
 * - Groups by LLC
 * - Consolidates all line items into a single executive email to the investor
 * - Consolidates all line items into a single master request to the Account & Compliance team
 * - Marks all requests as PROCESSED with a unique batch ID
 */
export async function processBatchPaymentRequests(requestIds: number[], userId: number): Promise<ProcessResult> {
  if (!requestIds || requestIds.length === 0) {
    return { success: false, processedCount: 0, totalAmount: 0, error: 'No payment requests provided' };
  }

  const db = getDb();
  const placeholders = requestIds.map(() => '?').join(',');
  const requests = db.prepare(`
    SELECT pr.*, 
           wo.wo_number, 
           wo.address as wo_address, 
           wo.department,
           c.name as client_name, 
           l.id as llc_id,
           l.name as llc_name,
           l.owner_name as llc_owner_name,
           l.owner_email as llc_owner_email,
           l.llc_email,
           u.name as requested_by_name
    FROM payment_requests pr
    JOIN work_orders wo ON pr.wo_id = wo.id
    LEFT JOIN clients c ON wo.client_id = c.id
    LEFT JOIN llcs l ON wo.llc_id = l.id
    JOIN users u ON pr.requested_by_id = u.id
    WHERE pr.id IN (${placeholders})
    ORDER BY l.name, wo.wo_number
  `).all(...requestIds) as any[];

  if (requests.length === 0) {
    return { success: false, processedCount: 0, totalAmount: 0, error: 'None of the requested payments were found' };
  }

  const user = db.prepare('SELECT id, name, role FROM users WHERE id = ?').get(userId) as any;
  const userName = user?.name || 'Operations Officer';

  const batchId = `BATCH-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

  // Group by LLC
  const llcGroups = new Map<string, any[]>();
  for (const r of requests) {
    const key = String(r.llc_id || r.llc_name || 'Default');
    if (!llcGroups.has(key)) llcGroups.set(key, []);
    llcGroups.get(key)!.push(r);
  }

  let totalBatchAmount = 0;
  const accountsEmail = 'accounts@winops.com';

  for (const [, group] of llcGroups.entries()) {
    const first = group[0];
    const llcName = first.llc_name || 'Operating LLC';
    const fallbackDomain = getFallbackDomain(llcName);
    const senderEmail = first.llc_email || `dispatch@${fallbackDomain}`;
    const investorEmail = first.llc_owner_email || `investors@${fallbackDomain}`;
    const ownerName = first.llc_owner_name || 'LLC Investor / Owner';

    const groupTotal = group.reduce((sum, r) => sum + Number(r.amount || 0), 0);
    totalBatchAmount += groupTotal;

    // Build consolidated summary rows
    const itemRows = group.map((r, idx) => {
      return `${idx + 1}. WO #${r.wo_number} | ${r.wo_address}\n   • Payee: ${r.payee_name} (${r.payee_type})\n   • Category: ${r.category} | Amount: ${formatUsd(r.amount)}\n   • Method: ${r.payment_method || 'Zelle/ACH'} (${r.payment_details || 'On file'})\n   • Notes: ${r.notes || 'Execution work'}`;
    }).join('\n------------------------------------------------------------\n');

    const subjectInvestor = `[Batch Payment Request] ${llcName} - ${group.length} Work Orders | Total: ${formatUsd(groupTotal)} (${batchId})`;
    const subjectAccounts = `[Accounting Batch Request] ${llcName} - ${group.length} Items | Total: ${formatUsd(groupTotal)} (${batchId})`;

    const bodyTextInvestor = `
============================================================
WINBRIDGE OPERATIONS — BATCH PAYMENT DISBURSEMENT SUMMARY
============================================================

Dear ${ownerName},

This is an automated consolidated notification regarding a batch of payment requests submitted for your operating entity:
LLC: ${llcName}
Batch ID: ${batchId}
Total Orders: ${group.length}
Total Requested Amount: ${formatUsd(groupTotal)}
Processed By: ${userName}
Date: ${new Date().toISOString().replace('T', ' ').substring(0, 19)} (UTC - 5)

ITEMIZED WORK ORDERS & DISBURSEMENTS:
------------------------------------------------------------
${itemRows}
------------------------------------------------------------

All items in this batch have been submitted to the Account & Compliance team as a unified disbursement package.

Sincerely,
${llcName} Operations Team
Sender: ${senderEmail}
`.trim();

    const bodyTextAccounts = `
============================================================
WINBRIDGE ACCOUNTING & COMPLIANCE — INCOMING BATCH PAYMENT
============================================================

ATTN: Accounting & Compliance Department

A consolidated batch payment request has been submitted for processing:

BATCH OVERVIEW:
------------------------------------------------------------
• Batch Identifier: ${batchId}
• Operating LLC: ${llcName}
• Investor / Owner: ${ownerName} (${investorEmail})
• Number of Requests: ${group.length}
• Total Batch Amount: ${formatUsd(groupTotal)}
• Processed By: ${userName}

CONSOLIDATED LEDGER:
------------------------------------------------------------
${itemRows}
------------------------------------------------------------

Please review the batch ledger and disburse according to approved schedules.
`.trim();

    // Log single batch email to investor
    addEmailLog({
      batch_id: batchId,
      sender_email: senderEmail,
      recipient_email: investorEmail,
      cc_email: accountsEmail,
      subject: subjectInvestor,
      body_text: bodyTextInvestor,
      status: 'SENT'
    });

    // Log single batch request to accounting
    addEmailLog({
      batch_id: batchId,
      sender_email: senderEmail,
      recipient_email: accountsEmail,
      subject: subjectAccounts,
      body_text: bodyTextAccounts,
      status: 'SENT'
    });

    // Update each payment request in the group
    for (const r of group) {
      updatePaymentRequest(r.id, {
        status: 'PROCESSED',
        batch_id: batchId,
        processed_by_id: userId,
        email_sent: 1,
        email_sent_at: new Date().toISOString(),
        email_recipient: investorEmail
      });

      // Log comment on work order
      insertWoCommentWithPpwSync(db, {
        woId: r.wo_id,
        userId,
        comment: `📦 [Batch Payment Processed]: ${r.category} for ${formatUsd(r.amount)} to ${r.payee_name} processed under Batch ${batchId}. Consolidated email dispatched to Investor (${investorEmail}) and Account & Compliance (${accountsEmail}).`,
        type: 'general',
      });

      // Log history
      db.prepare(`
        INSERT INTO wo_history (wo_id, user_id, action, old_status, new_status, details)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        r.wo_id,
        userId,
        `Payment Processed (${batchId})`,
        'QUEUED',
        'PROCESSED',
        `Payment request of ${formatUsd(r.amount)} included in Batch ${batchId} by ${userName}. Consolidated batch email sent to ${investorEmail}.`
      );
    }
  }

  return {
    success: true,
    batchId,
    processedCount: requests.length,
    totalAmount: totalBatchAmount
  };
}
