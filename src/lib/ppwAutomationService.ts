import { getDb, getSetting } from '@/lib/db';
import { getUtcMinus5DateTimeStr } from '@/lib/timezone';
import { createNotification } from '@/lib/notifications';

export type PushCommentOptions = {
  woId: number;
  commentId: number;
  comment: string;
  commentType?: string;
  ppwJobNoteStatus?: string | null;
  ppwJobNote?: string | null;
  author: {
    id: number;
    name: string;
    email?: string | null;
    role: string;
  };
  force?: boolean;
};

export type PushCommentResult = {
  success: boolean;
  skipped?: boolean;
  reason?: string;
  endpointUrl?: string;
  status?: number;
  response?: string;
  error?: string;
};

export type PpwQueueResult = {
  processed: number;
  success: number;
  failed: number;
  error?: string;
};

export type PpwQueueStatus = {
  running: boolean;
  timerActive: boolean;
  queueCount: number;
  lastRunTime: string | null;
  lastResult: {
    timestamp: string;
    processed: number;
    success: number;
    failed: number;
    error?: string;
  } | null;
};

declare global {
  var __ppwQueueTimer: NodeJS.Timeout | undefined;
  var __ppwQueueRunning: boolean | undefined;
  var __ppwQueueLastRunTime: string | undefined;
  var __ppwQueueLastResult: {
    timestamp: string;
    processed: number;
    success: number;
    failed: number;
    error?: string;
  } | undefined;
}

export type RdPpwAutomationConfig = {
  enabled: boolean;
  webhookUrl: string;
  apiKey: string;
};

/**
 * Returns the single common Residential Development PPW PUSH webhook configuration.
 * Completely isolated from Preservation's per-LLC webhook settings.
 */
export function getRdPpwAutomationConfig(): RdPpwAutomationConfig {
  const enabled = getSetting('rd_ppw_automation_enabled', '0') === '1';
  const webhookUrl = (
    getSetting('rd_ppw_automation_webhook_url', '') ||
    process.env.RD_PPW_AUTOMATION_WEBHOOK_URL ||
    ''
  ).trim();
  const apiKey = (
    getSetting('rd_ppw_automation_api_key', '') ||
    process.env.RD_PPW_AUTOMATION_API_KEY ||
    ''
  ).trim();
  return { enabled, webhookUrl, apiKey };
}

/**
 * Determines whether automated PPW Job Note comment push is enabled for a given work order.
 * - RESIDENTIAL_DEVELOPMENT: uses the single common Residential webhook (enabled + URL required).
 * - PRESERVATION (or unset): uses the existing per-LLC ppw_automation_enabled flag.
 * - Other departments: disabled.
 */
export function isPpwAutomationEnabledForWo(
  db: any,
  wo: { department?: string | null; llc_id?: number | null }
): boolean {
  if (!wo) return false;
  if (wo.department === 'RESIDENTIAL_DEVELOPMENT') {
    const rdConfig = getRdPpwAutomationConfig();
    return rdConfig.enabled && Boolean(rdConfig.webhookUrl);
  }
  const isPreservation = !wo.department || wo.department === 'PRESERVATION';
  if (!isPreservation) return false;
  if (!wo.llc_id) return false;
  const llcRow = db
    .prepare('SELECT ppw_automation_enabled FROM llcs WHERE id = ?')
    .get(wo.llc_id) as { ppw_automation_enabled: number } | undefined;
  return llcRow?.ppw_automation_enabled === 1;
}

/**
 * Pushes a work order comment to an external automation server configured to update Job Notes in PPW.
 * Dispatches a payload containing the Work Order Number, LLC Name, comment text, and metadata.
 */
export async function pushCommentToPpwAutomation(options: PushCommentOptions): Promise<PushCommentResult> {
  const db = getDb();

  // 1. Fetch work order and linked LLC / client details
  const wo = db.prepare(`
    SELECT wo.id, wo.wo_number, wo.llc_id, wo.ppw, wo.address, wo.work_type, wo.status, wo.department, wo.rd_stage,
           l.name as llc_name, l.ppw_automation_enabled, l.ppw_webhook_url, l.ppw_api_key,
           c.name as client_name
    FROM work_orders wo
    LEFT JOIN llcs l ON wo.llc_id = l.id
    LEFT JOIN clients c ON wo.client_id = c.id
    WHERE wo.id = ?
  `).get(options.woId) as {
    id: number;
    wo_number: string;
    llc_id: number | null;
    ppw: string | null;
    address: string;
    work_type: string;
    status: string;
    department: string | null;
    rd_stage: string | null;
    llc_name: string | null;
    ppw_automation_enabled: number | null;
    ppw_webhook_url: string | null;
    ppw_api_key: string | null;
    client_name: string | null;
  } | undefined;

  if (!wo) {
    return { success: false, error: 'Work order not found' };
  }

  const isRd = wo.department === 'RESIDENTIAL_DEVELOPMENT';
  const woDepartment = wo.department || 'PRESERVATION';
  const rdConfig = isRd ? getRdPpwAutomationConfig() : null;
  const isEnabled = isRd ? Boolean(rdConfig?.enabled) : wo.ppw_automation_enabled === 1;
  const llcName = wo.llc_name || 'Unassigned';

  // 2. Check if automation is enabled (unless force is requested, e.g. manual retry)
  if (!options.force && !isEnabled) {
    const disabledMsg = isRd
      ? 'Residential PPW webhook is disabled'
      : 'PPW automation disabled for this LLC';
    db.prepare(`
      UPDATE wo_comments 
      SET ppw_sync_status = 'disabled', ppw_sync_at = datetime('now', '-5 hours'), ppw_sync_response = ?
      WHERE id = ?
    `).run(disabledMsg, options.commentId);

    return {
      success: false,
      skipped: true,
      reason: isRd
        ? 'Residential PPW webhook is disabled'
        : `PPW automation is not enabled for LLC "${llcName}"`,
    };
  }

  // 3. Resolve target automation endpoint URL (strictly isolated for Residential)
  let endpointUrl = '';
  let apiKey = '';
  if (isRd) {
    endpointUrl = rdConfig?.webhookUrl || '';
    apiKey = rdConfig?.apiKey || '';
  } else {
    const customUrl = wo.ppw_webhook_url?.trim();
    const globalUrl = getSetting('ppw_automation_webhook_url', '') || process.env.PPW_AUTOMATION_WEBHOOK_URL || '';
    endpointUrl = customUrl || globalUrl;
    const customApiKey = wo.ppw_api_key?.trim();
    const globalApiKey = getSetting('ppw_automation_api_key', '');
    apiKey = customApiKey || globalApiKey;
  }

  if (!endpointUrl) {
    const noUrlMsg = isRd
      ? 'No Residential PPW webhook URL configured'
      : 'No automation endpoint URL configured';
    db.prepare(`
      UPDATE wo_comments 
      SET ppw_sync_status = 'no_url', ppw_sync_at = datetime('now', '-5 hours'), ppw_sync_response = ?
      WHERE id = ?
    `).run(noUrlMsg, options.commentId);

    return {
      success: false,
      skipped: true,
      reason: isRd
        ? 'No Residential PPW webhook URL configured'
        : `No automation endpoint URL configured for LLC "${llcName}" or global fallback`,
    };
  }

  // 4. Format comment with author name and construct standardized automation payload
  const timestampUs = getUtcMinus5DateTimeStr();
  const authorName = options.author?.name?.trim() || 'WinGrow User';
  const trimmedComment = (options.comment || '').trim();

  // Avoid duplicate author prefix if comment already contains one
  const hasAuthorPrefix = trimmedComment.startsWith(`[${authorName}]`) ||
                          trimmedComment.startsWith(`${authorName}:`) ||
                          trimmedComment.startsWith(`[${authorName}`) ||
                          trimmedComment.toLowerCase().startsWith(`[${authorName.toLowerCase()}`);

  const formattedComment = hasAuthorPrefix
    ? trimmedComment
    : `[${authorName}]: ${trimmedComment}`;

  const payload = {
    event: 'wo_comment_added',
    wo_number: wo.wo_number,
    llc_name: llcName,
    client_name: wo.client_name || null,
    rd_stage: wo.rd_stage || null,
    comment: formattedComment,
    note: formattedComment,
    job_note: formattedComment,
    raw_comment: options.comment,
    author_name: authorName,
    posted_by: authorName,
    user_name: authorName,
    author: {
      id: options.author.id,
      name: authorName,
      email: options.author.email || null,
      role: options.author.role,
    },
    ppw_number: wo.ppw || null,
    wo_id: wo.id,
    comment_id: options.commentId,
    comment_type: options.commentType || 'general',
    ppw_job_note_status: options.ppwJobNoteStatus || null,
    ppw_job_note: options.ppwJobNote || null,
    address: wo.address,
    work_type: wo.work_type,
    department: woDepartment,
    created_at: timestampUs,
    timestamp: new Date().toISOString(),
  };

  const payloadString = JSON.stringify(payload);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'WinGrow-PPW-Automation/1.0',
  };
  if (apiKey) {
    headers['x-api-key'] = apiKey;
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  // 5. Send POST request with 60s timeout (allows remote Playwright PPW automation to complete)
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 60000); // 60 second timeout for background processing

  try {
    const res = await fetch(endpointUrl, {
      method: 'POST',
      headers,
      body: payloadString,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    const responseText = await res.text().catch(() => '');
    const isOk = res.ok;
    const syncStatus = isOk ? 'synced' : 'failed';
    const truncatedResponse = responseText.substring(0, 500);

    // Update wo_comments
    db.prepare(`
      UPDATE wo_comments 
      SET ppw_sync_status = ?, ppw_sync_at = datetime('now', '-5 hours'), ppw_sync_response = ?
      WHERE id = ?
    `).run(syncStatus, truncatedResponse, options.commentId);

    // If successfully posted, mark work order PPW Job Note status as Updated
    if (isOk) {
      db.prepare(`
        UPDATE work_orders 
        SET ppw_job_note_status = 'Updated', ppw_job_note_updated_at = datetime('now', '-5 hours'), updated_at = datetime('now', '-5 hours')
        WHERE id = ?
      `).run(wo.id);
    }

    // Insert log
    db.prepare(`
      INSERT INTO ppw_automation_logs (
        wo_id, comment_id, llc_id, wo_number, llc_name, endpoint_url,
        request_payload, response_status, response_body, success, error_message
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      wo.id,
      options.commentId,
      wo.llc_id,
      wo.wo_number,
      llcName,
      endpointUrl,
      payloadString,
      res.status,
      truncatedResponse,
      isOk ? 1 : 0,
      isOk ? null : `HTTP ${res.status}: ${truncatedResponse}`
    );

    if (!isOk) {
      createNotification({
        department: isRd ? 'RESIDENTIAL_DEVELOPMENT' : woDepartment,
        category: 'issue',
        severity: 'warning',
        title: `PPW Sync Failed — WO #${wo.wo_number}`,
        message: `Automated PPW Job Note push failed (HTTP ${res.status}): ${truncatedResponse.slice(0, 140)}`,
        link: `/work-orders/${wo.id}`,
        entity_type: 'work_order',
        entity_id: wo.id,
        entity_ref: wo.wo_number,
        actor_id: null,
        actor_name: 'PPW Automation',
      });
    }

    return {
      success: isOk,
      endpointUrl,
      status: res.status,
      response: truncatedResponse,
      error: isOk ? undefined : `HTTP ${res.status}: ${truncatedResponse}`,
    };
  } catch (err: any) {
    clearTimeout(timeoutId);
    const errorMessage = err.name === 'AbortError' ? 'Request timed out after 60s' : (err.message || 'Network error');

    // Update wo_comments
    db.prepare(`
      UPDATE wo_comments 
      SET ppw_sync_status = 'failed', ppw_sync_at = datetime('now', '-5 hours'), ppw_sync_response = ?
      WHERE id = ?
    `).run(errorMessage, options.commentId);

    // Insert log
    db.prepare(`
      INSERT INTO ppw_automation_logs (
        wo_id, comment_id, llc_id, wo_number, llc_name, endpoint_url,
        request_payload, response_status, response_body, success, error_message
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).run(
      wo.id,
      options.commentId,
      wo.llc_id,
      wo.wo_number,
      llcName,
      endpointUrl,
      payloadString,
      null,
      null,
      errorMessage
    );

    createNotification({
      department: isRd ? 'RESIDENTIAL_DEVELOPMENT' : woDepartment,
      category: 'issue',
      severity: 'warning',
      title: `PPW Sync Failed — WO #${wo.wo_number}`,
      message: `Automated PPW Job Note push error: ${errorMessage}`,
      link: `/work-orders/${wo.id}`,
      entity_type: 'work_order',
      entity_id: wo.id,
      entity_ref: wo.wo_number,
      actor_id: null,
      actor_name: 'PPW Automation',
    });

    return {
      success: false,
      endpointUrl,
      error: errorMessage,
    };
  }
}

/**
 * Processes queued PPW Job Notes in order, sending them to the external automation server.
 * Runs sequentially to prevent overloading the remote Playwright browser instance.
 */
export async function processPpwQueue(departmentFilter?: string): Promise<PpwQueueResult> {
  if (global.__ppwQueueRunning) {
    return { processed: 0, success: 0, failed: 0 };
  }

  global.__ppwQueueRunning = true;
  global.__ppwQueueLastRunTime = getUtcMinus5DateTimeStr();

  let processed = 0;
  let successCount = 0;
  let failedCount = 0;

  try {
    const db = getDb();

    const deptClause =
      departmentFilter === 'RESIDENTIAL_DEVELOPMENT'
        ? `AND wo.department = 'RESIDENTIAL_DEVELOPMENT'`
        : departmentFilter === 'PRESERVATION'
          ? `AND (wo.department = 'PRESERVATION' OR wo.department IS NULL)`
          : '';

    // Fetch queued comments (status IN ('queued', 'pending')) ordered by creation time
    const queuedComments = db.prepare(`
      SELECT wc.id as comment_id, wc.wo_id, wc.comment, wc.type as comment_type,
             wc.ppw_job_note_status, wc.ppw_job_note,
             u.id as user_id, u.name as user_name, u.email as user_email, u.role as user_role,
             wo.wo_number, wo.llc_id, l.name as llc_name, l.ppw_automation_enabled, l.ppw_webhook_url
      FROM wo_comments wc
      JOIN work_orders wo ON wc.wo_id = wo.id
      LEFT JOIN users u ON wc.user_id = u.id
      LEFT JOIN llcs l ON wo.llc_id = l.id
      WHERE wc.ppw_sync_status IN ('queued', 'pending')
      ${deptClause}
      ORDER BY wc.id ASC
      LIMIT 10
    `).all() as Array<{
      comment_id: number;
      wo_id: number;
      comment: string;
      comment_type?: string;
      ppw_job_note_status?: string | null;
      ppw_job_note?: string | null;
      user_id: number;
      user_name: string;
      user_email?: string | null;
      user_role: string;
      wo_number: string;
      llc_id: number | null;
      llc_name: string | null;
      ppw_automation_enabled: number | null;
      ppw_webhook_url: string | null;
    }>;

    for (const item of queuedComments) {
      processed++;

      // Mark as syncing so subsequent passes or UI know it is currently in flight
      db.prepare(`
        UPDATE wo_comments
        SET ppw_sync_status = 'syncing', ppw_sync_response = 'Syncing to PPW...'
        WHERE id = ?
      `).run(item.comment_id);

      const result = await pushCommentToPpwAutomation({
        woId: item.wo_id,
        commentId: item.comment_id,
        comment: item.comment,
        commentType: item.comment_type || 'general',
        ppwJobNoteStatus: item.ppw_job_note_status,
        ppwJobNote: item.ppw_job_note,
        author: {
          id: item.user_id || 0,
          name: item.user_name || 'System',
          email: item.user_email || null,
          role: item.user_role || 'SYSTEM',
        },
        force: true, // Queued items are explicit requests
      });

      if (result.success) {
        successCount++;
      } else {
        failedCount++;
      }
    }

    const res: PpwQueueResult = { processed, success: successCount, failed: failedCount };
    global.__ppwQueueLastResult = {
      timestamp: getUtcMinus5DateTimeStr(),
      ...res,
    };
    return res;
  } catch (err: any) {
    const res: PpwQueueResult = { processed, success: successCount, failed: failedCount, error: err.message };
    global.__ppwQueueLastResult = {
      timestamp: getUtcMinus5DateTimeStr(),
      ...res,
    };
    return res;
  } finally {
    global.__ppwQueueRunning = false;
  }
}

/**
 * Starts the background PPW queue daemon, running every intervalMs (default 30 seconds).
 */
export function startPpwQueueService(intervalMs = 30000) {
  if (global.__ppwQueueTimer) {
    return;
  }

  console.log(`[PPW Queue Service] Initializing daemon (Interval: ${intervalMs / 1000}s)`);

  // Run initial pass after a brief 5-second startup grace period
  setTimeout(() => {
    processPpwQueue().catch(err => console.error('[PPW Queue Service] Initial pass error:', err));
  }, 5000);

  global.__ppwQueueTimer = setInterval(() => {
    processPpwQueue().catch(err => console.error('[PPW Queue Service] Interval run error:', err));
  }, intervalMs);
}

/**
 * Triggers an immediate asynchronous queue processing pass without waiting for the 30-second interval.
 */
export function triggerPpwQueueProcessing() {
  setTimeout(() => {
    processPpwQueue().catch(err => console.error('[PPW Queue Service] Trigger error:', err));
  }, 300);
}

/**
 * Gets the current status of the PPW queue service (optionally scoped by department).
 */
export function getPpwQueueStatus(department?: string): PpwQueueStatus {
  const db = getDb();
  let queueCount = 0;
  if (department === 'RESIDENTIAL_DEVELOPMENT') {
    queueCount = (db.prepare(`
      SELECT COUNT(*) as count
      FROM wo_comments wc
      JOIN work_orders wo ON wc.wo_id = wo.id
      WHERE wc.ppw_sync_status IN ('queued', 'pending', 'syncing')
        AND wo.department = 'RESIDENTIAL_DEVELOPMENT'
    `).get() as { count: number }).count;
  } else if (department === 'PRESERVATION') {
    queueCount = (db.prepare(`
      SELECT COUNT(*) as count
      FROM wo_comments wc
      JOIN work_orders wo ON wc.wo_id = wo.id
      WHERE wc.ppw_sync_status IN ('queued', 'pending', 'syncing')
        AND (wo.department = 'PRESERVATION' OR wo.department IS NULL)
    `).get() as { count: number }).count;
  } else {
    queueCount = (db.prepare(`
      SELECT COUNT(*) as count FROM wo_comments WHERE ppw_sync_status IN ('queued', 'pending', 'syncing')
    `).get() as { count: number }).count;
  }

  return {
    running: Boolean(global.__ppwQueueRunning),
    timerActive: Boolean(global.__ppwQueueTimer),
    queueCount,
    lastRunTime: global.__ppwQueueLastRunTime || null,
    lastResult: global.__ppwQueueLastResult || null,
  };
}

/**
 * Sends a ping/test payload to verify external automation server connectivity.
 */
export async function testPpwAutomationEndpoint(
  url: string,
  llcName?: string,
  woNumber?: string,
  apiKeyOverride?: string,
  department: string = 'PRESERVATION'
): Promise<{ success: boolean; status?: number; body?: string; error?: string }> {
  if (!url || !url.trim()) {
    return { success: false, error: 'Endpoint URL is required' };
  }

  const isRd = department === 'RESIDENTIAL_DEVELOPMENT';
  const cleanUrl = url.trim();
  const apiKey = (apiKeyOverride !== undefined && apiKeyOverride !== null && apiKeyOverride !== '')
    ? apiKeyOverride.trim()
    : (isRd ? getRdPpwAutomationConfig().apiKey : getSetting('ppw_automation_api_key', ''));

  const testComment = isRd
    ? 'Test connection from WinGrow Residential PPW Job Note Webhook'
    : 'Test connection from WinGrow PPW Job Note Automation';

  const payload: Record<string, any> = {
    event: 'test_ping',
    wo_number: woNumber || (isRd ? 'RD-TEST-9999' : 'TEST-WO-9999'),
    llc_name: llcName || (isRd ? 'Residential LLC' : 'Expert'),
    comment: testComment,
    author_name: 'WinGrow System',
    posted_by: 'WinGrow System',
    author: {
      name: 'WinGrow System',
      role: 'SUPER_ADMIN',
    },
    department: isRd ? 'RESIDENTIAL_DEVELOPMENT' : department,
    timestamp: new Date().toISOString(),
  };

  if (isRd) {
    payload.rd_stage = 'In progress';
    payload.client_name = 'Sample Client';
    payload.note = testComment;
    payload.job_note = testComment;
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'WinGrow-PPW-Automation/1.0',
  };
  if (apiKey) {
    headers['x-api-key'] = apiKey;
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 25000); // 25 second timeout for remote PPW browser lookup

  try {
    const res = await fetch(cleanUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    const text = await res.text().catch(() => '');
    // Status 200 is success. Status 422 where bot reports WO was searched in PPW also proves auth and connectivity succeeded.
    const isSuccess = res.ok || (res.status === 422 && text.includes('not found in PPW search'));

    return {
      success: isSuccess,
      status: res.status,
      body: text.substring(0, 500),
      error: isSuccess ? undefined : (res.status === 401 ? 'Unauthorized: Invalid or missing API key. Please check your API key.' : `HTTP ${res.status}: ${text.substring(0, 300)}`),
    };
  } catch (err: any) {
    clearTimeout(timeoutId);
    return {
      success: false,
      error: err.name === 'AbortError' ? 'Connection timed out after 25s' : (err.message || 'Network error'),
    };
  }
}

/**
 * Retries pushing an existing comment to PPW Automation by putting it into the queue.
 */
export async function retryCommentPpwPush(commentId: number): Promise<{ success: boolean; queued: boolean; error?: string }> {
  const db = getDb();

  const commentRow = db.prepare(`
    SELECT wc.*, u.name as user_name
    FROM wo_comments wc
    JOIN users u ON wc.user_id = u.id
    WHERE wc.id = ?
  `).get(commentId) as any;

  if (!commentRow) {
    return { success: false, queued: false, error: 'Comment not found' };
  }

  db.prepare(`
    UPDATE wo_comments 
    SET ppw_sync_status = 'queued', ppw_sync_response = 'Queued for retry', ppw_sync_at = datetime('now', '-5 hours')
    WHERE id = ?
  `).run(commentId);

  // Trigger queue drain asynchronously
  triggerPpwQueueProcessing();

  return {
    success: true,
    queued: true,
  };
}

/**
 * Returns recent PPW automation logs (optionally scoped by department).
 */
export function getPpwAutomationLogs(limit = 40, department?: string) {
  const db = getDb();
  if (department === 'RESIDENTIAL_DEVELOPMENT') {
    return db.prepare(`
      SELECT pal.*
      FROM ppw_automation_logs pal
      JOIN work_orders wo ON pal.wo_id = wo.id
      WHERE wo.department = 'RESIDENTIAL_DEVELOPMENT'
      ORDER BY pal.created_at DESC
      LIMIT ?
    `).all(limit);
  }
  if (department === 'PRESERVATION') {
    return db.prepare(`
      SELECT pal.*
      FROM ppw_automation_logs pal
      JOIN work_orders wo ON pal.wo_id = wo.id
      WHERE wo.department = 'PRESERVATION' OR wo.department IS NULL
      ORDER BY pal.created_at DESC
      LIMIT ?
    `).all(limit);
  }
  return db.prepare(`
    SELECT * FROM ppw_automation_logs
    ORDER BY created_at DESC
    LIMIT ?
  `).all(limit);
}


/**
 * Inserts a work order comment and automatically queues it for PPW Job Note push:
 * - Preservation: when the work order's LLC has PPW automation enabled.
 * - Residential Development: when the single common Residential PPW webhook is enabled and configured.
 */
export function insertWoCommentWithPpwSync(
  db: any,
  params: {
    woId: number | string;
    userId: number;
    comment: string;
    type?: string;
    ppwJobNoteStatus?: string | null;
    ppwJobNote?: string | null;
  }
) {
  const targetWo = db.prepare('SELECT id, llc_id, department FROM work_orders WHERE id = ?').get(params.woId) as any;
  const isPpwAuto = targetWo ? isPpwAutomationEnabledForWo(db, targetWo) : false;
  const isRd = targetWo?.department === 'RESIDENTIAL_DEVELOPMENT';
  const syncStatus = isPpwAuto ? 'queued' : 'skipped';
  const syncResponse = isPpwAuto
    ? (isRd ? 'Queued for Residential PPW webhook push' : 'Queued for automated PPW Job Note push')
    : null;
  const effectivePpwStatus = params.ppwJobNoteStatus || (isPpwAuto ? 'Updated' : null);

  const result = db.prepare(`
    INSERT INTO wo_comments (wo_id, user_id, comment, type, ppw_job_note_status, ppw_job_note, ppw_sync_status, ppw_sync_response)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    params.woId,
    params.userId,
    params.comment,
    params.type || 'general',
    effectivePpwStatus,
    params.ppwJobNote || null,
    syncStatus,
    syncResponse
  );

  if (isPpwAuto) {
    triggerPpwQueueProcessing();
  }

  return result;
}
