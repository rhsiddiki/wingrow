import { getDb } from './db';

export interface AnalyticsWidget {
  id: string;
  type: 'kpi' | 'bar' | 'line' | 'donut' | 'table';
  title: string;
  description?: string;
  value?: string | number;
  subtext?: string;
  icon?: string;
  xKey?: string;
  yKey?: string;
  nameKey?: string;
  valueKey?: string;
  data?: any[];
  columns?: { key: string; label: string; format?: 'currency' | 'date' | 'badge' | 'number' }[];
}

export interface AnalyticsResponse {
  summary: string;
  sql: string;
  widgets: AnalyticsWidget[];
  rawData: any[];
  rowCount: number;
  executionTimeMs: number;
  error?: string;
}

export interface OllamaStatus {
  online: boolean;
  model: string;
  baseUrl: string;
  modelsAvailable: string[];
}

/**
 * Returns current Ollama configuration from system_settings with environment fallback
 */
export function getOllamaConfig(): { baseUrl: string; model: string } {
  try {
    const db = getDb();
    const urlRow = db.prepare("SELECT value FROM system_settings WHERE key = 'ollama_base_url'").get() as { value: string } | undefined;
    const modelRow = db.prepare("SELECT value FROM system_settings WHERE key = 'ollama_model'").get() as { value: string } | undefined;
    return {
      baseUrl: (urlRow?.value || process.env.OLLAMA_BASE_URL || 'http://localhost:11434').trim().replace(/\/$/, ''),
      model: (modelRow?.value || process.env.OLLAMA_MODEL || 'qwen2.5-coder:7b').trim(),
    };
  } catch {
    return {
      baseUrl: (process.env.OLLAMA_BASE_URL || 'http://localhost:11434').trim().replace(/\/$/, ''),
      model: (process.env.OLLAMA_MODEL || 'qwen2.5-coder:7b').trim(),
    };
  }
}

/**
 * Checks connectivity to local Ollama and verifies model availability
 */
export async function checkOllamaHealth(): Promise<OllamaStatus> {
  const { baseUrl, model } = getOllamaConfig();
  try {
    const res = await fetch(`${baseUrl}/api/tags`, {
      method: 'GET',
      headers: { 'Accept': 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) {
      return { online: false, model, baseUrl, modelsAvailable: [] };
    }
    const data = await res.json();
    const modelsAvailable = (data.models || []).map((m: any) => m.name || m.model);
    return {
      online: true,
      model,
      baseUrl,
      modelsAvailable,
    };
  } catch {
    return { online: false, model, baseUrl, modelsAvailable: [] };
  }
}

const DATABASE_SCHEMA_PROMPT = `You are the WinGrow Executive Analytics SQL and Dashboard Assistant.
Your task is to analyze user questions regarding property operations, generate safe SQLite SQL queries, and configure executive dashboard visualizations.

DATABASE SCHEMA (SQLite in WAL mode):
- work_orders (
    id INTEGER PRIMARY KEY,
    wo_number TEXT NOT NULL,
    client_id INTEGER REFERENCES clients(id),
    llc_id INTEGER REFERENCES llcs(id),
    department TEXT CHECK (department IN ('PRESERVATION', 'RESIDENTIAL_DEVELOPMENT', 'COMMERCIAL', 'IT_SYSTEMS')),
    status TEXT NOT NULL (Common statuses: 'Pending RFO', 'Need to Assign', 'Not in Action', 'In Progress', 'Follow Up', 'Submitted', 'Re-Submitted', 'RTV', 'Paid & Closed', 'Cancelled', 'Imported', 'Assigned', 'Scheduled', 'RFO', 'Closed'),
    cancellation_status TEXT (NULL, 'PENDING_APPROVAL', 'APPROVED', 'REJECTED'),
    priority TEXT ('Low', 'Normal', 'Medium', 'High', 'Urgent'),
    work_type TEXT ('Grass cut', 'Initial Secure', 'Winterization', 'Bid Approval', 'Roof Repair', 'Rehab', etc.),
    address TEXT, city TEXT, state TEXT, zip TEXT,
    invoice_amount REAL DEFAULT 0, -- Approved / Client Billing Amount
    contractor_payment REAL DEFAULT 0, -- Contractor Expense
    due_date TEXT (YYYY-MM-DD),
    created_at TEXT (YYYY-MM-DD HH:MM:SS),
    updated_at TEXT (YYYY-MM-DD HH:MM:SS),
    assigned_bdo_id INTEGER REFERENCES users(id),
    assigned_cro_id INTEGER REFERENCES users(id),
    rd_stage TEXT ('Imported', 'Assigned', 'Scheduled', 'In progress', 'RFO', 'Closed'),
    is_issue INTEGER DEFAULT 0
  )
- clients (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL (e.g. 'MCS', 'Cyprexx', 'MSI', 'Guardian', 'ZVN', 'Edify'),
    discount_rate REAL DEFAULT 0
  )
- llcs (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL (e.g. 'Expert', 'Credence', 'Rentafix', 'Americare', 'ZnZ'),
    department TEXT
  )
- users (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    role TEXT ('SUPER_ADMIN', 'HOD', 'MANAGER', 'BDO_MANAGER', 'BDO', 'CRO', 'ACCOUNTS', 'OFFICER'),
    department TEXT
  )
- wo_cancellation_requests (
    id INTEGER PRIMARY KEY,
    wo_id INTEGER REFERENCES work_orders(id),
    requested_by_id INTEGER REFERENCES users(id),
    reason TEXT,
    status TEXT ('PENDING', 'APPROVED', 'REJECTED'),
    created_at TEXT
  )
- rd_contractors (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    trade TEXT,
    rating REAL,
    department TEXT
  )
- llc_client_discounts (
    llc_id INTEGER, client_id INTEGER, discount_rate REAL
  )

SAFETY & QUERY RULES:
1. ONLY generate read-only SELECT or WITH ... SELECT queries.
2. NEVER generate INSERT, UPDATE, DELETE, DROP, ALTER, TRUNCATE, or CREATE statements.
3. Keep queries performant and safe. Include a LIMIT clause (max 200) if returning unaggregated rows.
4. Date functions in SQLite:
   - For current month: wo.created_at >= date('now', 'start of month')
   - For last 30 days: wo.created_at >= date('now', '-30 days')
   - For today: date(wo.created_at) = date('now')
   - For grouping by date: strftime('%Y-%m-%d', wo.created_at) AS day, or strftime('%Y-%m', wo.created_at) AS month
   - Do NOT use invalid SQLite date modifiers like 'end of month'.
5. Operational metrics in WinGrow:
   - Approval amount: wo.invoice_amount (SUM(wo.invoice_amount) AS total_approval_amount)
   - Contractor cost: wo.contractor_payment
   - Gross Margin: SUM(wo.invoice_amount - wo.contractor_payment) AS gross_margin
   - Bid Approvals: wo.work_type = 'Bid Approval'
   - Pending Cancellation Requests: wo.cancellation_status = 'PENDING_APPROVAL' or wcr.status = 'PENDING'
   - Always join clients c ON wo.client_id = c.id and llcs l ON wo.llc_id = l.id when displaying client/LLC names.

RESPONSE FORMAT:
You MUST respond with a single valid JSON object containing:
{
  "summary": "1-2 sentence executive finding or explanation of the data.",
  "sql": "SELECT ...",
  "widgets": [
    {
      "type": "kpi",
      "title": "Metric Title",
      "dataKey": "column_name_from_sql_or_calculated",
      "format": "currency" | "number" | "percentage",
      "icon": "💵" | "📋" | "⚡" | "🚫" | "📈",
      "subtext": "brief context"
    },
    {
      "type": "bar" | "line" | "donut" | "table",
      "title": "Widget Title",
      "xKey": "category_column_for_x_axis",
      "yKey": "numeric_column_for_y_axis",
      "nameKey": "category_column_for_donut",
      "valueKey": "numeric_column_for_donut",
      "description": "Optional short description"
    }
  ]
}

DO NOT output markdown code fences (\`\`\`json) outside the JSON. Return pure JSON only.`;

/**
 * Validates that an SQL query is strictly read-only and safe
 */
export function isQuerySafe(sql: string): { safe: boolean; reason?: string } {
  if (!sql || typeof sql !== 'string') {
    return { safe: false, reason: 'Empty query' };
  }
  const clean = sql.trim().replace(/\/\*[\s\S]*?\*\/|--.*$/gm, '').trim();
  const upper = clean.toUpperCase();

  // Must begin with SELECT or WITH
  if (!upper.startsWith('SELECT') && !upper.startsWith('WITH')) {
    return { safe: false, reason: 'Only SELECT or WITH queries are permitted' };
  }

  // Forbidden destructive keywords
  const forbidden = [
    'INSERT ', 'UPDATE ', 'DELETE ', 'DROP ', 'ALTER ', 'TRUNCATE ',
    'CREATE ', 'REPLACE ', 'ATTACH ', 'DETACH ', 'PRAGMA ', 'VACUUM',
    'REINDEX', 'SAVEPOINT', 'RELEASE ', 'TRANSACTION'
  ];

  for (const keyword of forbidden) {
    if (upper.includes(keyword)) {
      return { safe: false, reason: `Query contains forbidden operation: ${keyword.trim()}` };
    }
  }

  return { safe: true };
}

/**
 * Executes a sanitized read-only query against winbdo.db
 */
export function executeReadOnlyQuery(sql: string): { rows: any[]; executionTimeMs: number; error?: string } {
  const safety = isQuerySafe(sql);
  if (!safety.safe) {
    return { rows: [], executionTimeMs: 0, error: safety.reason };
  }

  const db = getDb();
  const start = performance.now();
  try {
    // Add safety limit if not present and not an aggregation without group by
    let finalSql = sql.trim();
    if (!finalSql.toUpperCase().includes('LIMIT') && !finalSql.toUpperCase().includes('COUNT(')) {
      finalSql += ' LIMIT 200';
    }

    const rows = db.prepare(finalSql).all();
    const executionTimeMs = Math.round(performance.now() - start);
    return { rows, executionTimeMs };
  } catch (err: any) {
    const executionTimeMs = Math.round(performance.now() - start);
    return { rows: [], executionTimeMs, error: err.message || 'SQL execution failed' };
  }
}

/**
 * Main function: calls local Ollama model (qwen2.5-coder:7b), extracts SQL and widgets,
 * executes query, and attaches real data to widgets.
 */
export async function runAnalyticsChat(
  userPrompt: string,
  history: { role: 'user' | 'assistant'; content: string; sql?: string }[] = [],
  contextDepartment: string = 'PRESERVATION'
): Promise<AnalyticsResponse> {
  const { baseUrl, model } = getOllamaConfig();

  const messages = [
    { role: 'system', content: `${DATABASE_SCHEMA_PROMPT}\n\nCurrent department context is: ${contextDepartment}. If user does not specify department, focus primarily on ${contextDepartment}.` },
    ...history.slice(-6).map(h => ({
      role: h.role,
      content: h.role === 'assistant' && h.sql ? `${h.content}\n\n[Executed SQL: ${h.sql}]` : h.content,
    })),
    { role: 'user', content: userPrompt },
  ];

  const startTime = performance.now();

  try {
    const res = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages,
        stream: false,
        options: {
          temperature: 0.1,
          num_ctx: 8192,
        },
      }),
      signal: AbortSignal.timeout(30000), // 30s timeout for local 7b model
    });

    if (!res.ok) {
      const errText = await res.text();
      return {
        summary: `Ollama connection error (HTTP ${res.status}): ${errText}`,
        sql: '',
        widgets: [],
        rawData: [],
        rowCount: 0,
        executionTimeMs: Math.round(performance.now() - startTime),
        error: `Ollama returned ${res.status}`,
      };
    }

    const data = await res.json();
    const rawReply = data.message?.content || '';

    // Extract JSON block from response
    let parsedJson: any = null;
    try {
      // First attempt direct parse
      parsedJson = JSON.parse(rawReply);
    } catch {
      // Try extracting json block inside ```json ... ``` or { ... }
      const match = rawReply.match(/\{[\s\S]*\}/);
      if (match) {
        try {
          parsedJson = JSON.parse(match[0]);
        } catch (e) {
          // Fallback parsing failed
        }
      }
    }

    if (!parsedJson || !parsedJson.sql) {
      // Fallback: If model answered in prose or raw SQL
      const sqlMatch = rawReply.match(/SELECT[\s\S]*?(?:;|\n\n|$)/i);
      if (sqlMatch) {
        parsedJson = {
          summary: rawReply.replace(/```[\s\S]*?```/g, '').trim() || 'Custom analysis generated.',
          sql: sqlMatch[0].trim().replace(/;$/, ''),
          widgets: [{ type: 'table', title: 'Query Results' }],
        };
      } else {
        return {
          summary: rawReply,
          sql: '',
          widgets: [],
          rawData: [],
          rowCount: 0,
          executionTimeMs: Math.round(performance.now() - startTime),
        };
      }
    }

    // Execute the SQL query
    let queryResult = executeReadOnlyQuery(parsedJson.sql);

    // Auto-repair retry if query failed
    if (queryResult.error) {
      try {
        const repairRes = await fetch(`${baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            messages: [
              ...messages,
              { role: 'assistant', content: JSON.stringify(parsedJson) },
              { role: 'user', content: `The SQL query failed with SQLite error: "${queryResult.error}". Please correct the SQL query and reply with the fixed JSON object only.` }
            ],
            stream: false,
            options: { temperature: 0.1 },
          }),
          signal: AbortSignal.timeout(20000),
        });

        if (repairRes.ok) {
          const repairData = await repairRes.json();
          const repairMatch = (repairData.message?.content || '').match(/\{[\s\S]*\}/);
          if (repairMatch) {
            const fixedJson = JSON.parse(repairMatch[0]);
            if (fixedJson.sql) {
              const retryResult = executeReadOnlyQuery(fixedJson.sql);
              if (!retryResult.error) {
                parsedJson = fixedJson;
                queryResult = retryResult;
              }
            }
          }
        }
      } catch {
        // Retry failed, keep original error
      }
    }

    const rawData = queryResult.rows || [];
    const executionTimeMs = queryResult.executionTimeMs;

    // Attach data and computed values to widgets
    const widgets: AnalyticsWidget[] = (parsedJson.widgets || []).map((w: any, idx: number) => {
      const widgetId = `widget-${idx}-${Date.now()}`;
      if (w.type === 'kpi') {
        let val = w.value;
        if (val === undefined && w.dataKey && rawData.length > 0) {
          val = rawData[0][w.dataKey];
        }
        if (val === undefined && rawData.length > 0) {
          const firstKey = Object.keys(rawData[0])[0];
          val = rawData[0][firstKey];
        }

        // Format KPI value
        let formattedVal = String(val ?? '0');
        if (typeof val === 'number') {
          if (w.format === 'currency' || (w.title && w.title.toLowerCase().includes('amount') || w.title.toLowerCase().includes('revenue'))) {
            formattedVal = `$${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
          } else if (w.format === 'percentage') {
            formattedVal = `${val.toFixed(1)}%`;
          } else {
            formattedVal = val.toLocaleString('en-US');
          }
        }

        return {
          id: widgetId,
          type: 'kpi',
          title: w.title || 'Summary Metric',
          value: formattedVal,
          subtext: w.subtext,
          icon: w.icon || '📊',
        };
      }

      // Chart or Table widget
      return {
        id: widgetId,
        type: w.type || 'table',
        title: w.title || 'Data View',
        description: w.description,
        xKey: w.xKey,
        yKey: w.yKey,
        nameKey: w.nameKey,
        valueKey: w.valueKey,
        data: rawData,
        columns: w.columns || (rawData.length > 0 ? Object.keys(rawData[0]).map(k => ({ key: k, label: k.replace(/_/g, ' ').toUpperCase() })) : []),
      };
    });

    // If no widgets returned or only raw data, auto-create widgets
    if (widgets.length === 0 && rawData.length > 0) {
      widgets.push({
        id: `widget-auto-${Date.now()}`,
        type: 'table',
        title: 'Query Results',
        data: rawData,
        columns: Object.keys(rawData[0]).map(k => ({ key: k, label: k.replace(/_/g, ' ').toUpperCase() })),
      });
    }

    return {
      summary: parsedJson.summary || 'Analysis completed successfully.',
      sql: parsedJson.sql,
      widgets,
      rawData,
      rowCount: rawData.length,
      executionTimeMs,
      error: queryResult.error,
    };
  } catch (err: any) {
    return {
      summary: `Failed to complete analysis: ${err.message || 'Unknown error'}`,
      sql: '',
      widgets: [],
      rawData: [],
      rowCount: 0,
      executionTimeMs: Math.round(performance.now() - startTime),
      error: err.message,
    };
  }
}
