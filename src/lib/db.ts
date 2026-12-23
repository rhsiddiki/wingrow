import Database from 'better-sqlite3';
import path from 'path';
import { hashSync } from 'bcryptjs';
import { normalizeWoContractors } from '@/lib/woContractors';
import { extractStateFromAddress } from './stateParser';
import { parseUsEasternToEpochMs } from './timezone';
import { enqueueWorkOrderSpam, extractBestEffortWoFields, looksLikeWorkOrderMessage } from './spamQueue';

const DB_PATH = path.join(process.cwd(), 'winbdo.db');

let db: Database.Database | null = null;

export function getDb(): Database.Database {
  if (!db) {
    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    db.pragma('busy_timeout = 5000');
    db.pragma('foreign_keys = ON');
    initializeDb(db);
    if (typeof window === 'undefined') {
      import('./teamsSyncService').then(m => m.startTeamsAutoSyncService(60000)).catch(() => {});
      import('./teamsWatcherService').then(m => m.startTeamsWatcherService()).catch(() => {});
      import('./ppwAutomationService').then(m => m.startPpwQueueService(30000)).catch(() => {});
      import('./communicationSyncService').then(m => m.startCommunicationAutoSyncService(15 * 60 * 1000)).catch(() => {});
    }
  }
  return db;
}

function initializeDb(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('SUPER_ADMIN', 'HOD', 'MANAGER', 'BDO_MANAGER', 'BDO', 'CRO', 'ACCOUNTS', 'OFFICER')),
      active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS clients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      department TEXT NOT NULL DEFAULT 'PRESERVATION',
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(name, department)
    );

    CREATE TABLE IF NOT EXISTS llcs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      department TEXT NOT NULL DEFAULT 'PRESERVATION',
      team_id INTEGER REFERENCES cro_teams(id),
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(name, department)
    );

    CREATE TABLE IF NOT EXISTS llc_cro_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      llc_id INTEGER NOT NULL,
      cro_id INTEGER NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(llc_id, cro_id),
      FOREIGN KEY (llc_id) REFERENCES llcs(id) ON DELETE CASCADE,
      FOREIGN KEY (cro_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS work_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      wo_number TEXT UNIQUE NOT NULL,
      address TEXT NOT NULL,
      client_id INTEGER NOT NULL,
      llc_id INTEGER,
      ppw TEXT,
      ppw_date TEXT,
      work_type TEXT DEFAULT 'Bid Request',
      invoice_amount REAL,
      contractor_payment REAL,
      client_invoice_amount REAL,
      bid_count INTEGER,
      bid_amount REAL,
      in_field_submitted INTEGER DEFAULT 0,
      created_date TEXT DEFAULT (datetime('now')),
      rfo_date TEXT,
      due_date TEXT,
      priority TEXT DEFAULT 'Medium' CHECK(priority IN ('Low', 'Medium', 'High', 'Urgent')),
      status TEXT DEFAULT 'Pending RFO',
      assigned_bdo_id INTEGER,
      assigned_cro_id INTEGER,
      assigned_by_id INTEGER,
      issue_type TEXT CHECK(issue_type IN ('Client', 'CRO', 'BDO') OR issue_type IS NULL),
      rtv_at TEXT,
      ppw_job_note_status TEXT,
      ppw_job_note_updated_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (client_id) REFERENCES clients(id),
      FOREIGN KEY (llc_id) REFERENCES llcs(id),
      FOREIGN KEY (assigned_bdo_id) REFERENCES users(id),
      FOREIGN KEY (assigned_cro_id) REFERENCES users(id),
      FOREIGN KEY (assigned_by_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS wo_comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      wo_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      comment TEXT NOT NULL,
      type TEXT DEFAULT 'general' CHECK(type IN ('general', 'issue', 'rtv', 'followup')),
      ppw_job_note_status TEXT,
      ppw_job_note TEXT,
      created_at TEXT DEFAULT (datetime('now', '-5 hours')),
      FOREIGN KEY (wo_id) REFERENCES work_orders(id),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS wo_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      wo_id INTEGER NOT NULL,
      user_id INTEGER,
      action TEXT NOT NULL,
      old_status TEXT,
      new_status TEXT,
      details TEXT,
      created_at TEXT DEFAULT (datetime('now', '-5 hours')),
      FOREIGN KEY (wo_id) REFERENCES work_orders(id),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS teams_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sender TEXT DEFAULT 'Teams Dispatcher',
      raw_message TEXT NOT NULL,
      parsed_wo_number TEXT,
      action_taken TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT DEFAULT (datetime('now'))
    );
  `);

  // Default target teams group setting
  db.prepare(`
    INSERT OR IGNORE INTO system_settings (key, value)
    VALUES ('teams_group_name', 'WO# Import group')
  `).run();

  // Ensure llc_cro_assignments exists
  db.exec(`
    CREATE TABLE IF NOT EXISTS llc_cro_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      llc_id INTEGER NOT NULL,
      cro_id INTEGER NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(llc_id, cro_id),
      FOREIGN KEY (llc_id) REFERENCES llcs(id) ON DELETE CASCADE,
      FOREIGN KEY (cro_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  // Ensure ppw_date and ppw_job_note columns exist
  try {
    const tableInfo = db.prepare('PRAGMA table_info(work_orders)').all() as { name: string }[];
    const hasPpwDate = tableInfo.some(col => col.name === 'ppw_date');
    if (!hasPpwDate) {
      db.prepare('ALTER TABLE work_orders ADD COLUMN ppw_date TEXT').run();
    }
    const hasPpwJobNoteStatus = tableInfo.some(col => col.name === 'ppw_job_note_status');
    if (!hasPpwJobNoteStatus) {
      db.prepare('ALTER TABLE work_orders ADD COLUMN ppw_job_note_status TEXT').run();
    }
    const hasPpwJobNoteUpdatedAt = tableInfo.some(col => col.name === 'ppw_job_note_updated_at');
    if (!hasPpwJobNoteUpdatedAt) {
      db.prepare('ALTER TABLE work_orders ADD COLUMN ppw_job_note_updated_at TEXT').run();
    }

    const commentInfo = db.prepare('PRAGMA table_info(wo_comments)').all() as { name: string }[];
    const hasCommentPpwStatus = commentInfo.some(col => col.name === 'ppw_job_note_status');
    if (!hasCommentPpwStatus) {
      db.prepare('ALTER TABLE wo_comments ADD COLUMN ppw_job_note_status TEXT').run();
    }
    const hasCommentPpwNote = commentInfo.some(col => col.name === 'ppw_job_note');
    if (!hasCommentPpwNote) {
      db.prepare('ALTER TABLE wo_comments ADD COLUMN ppw_job_note TEXT').run();
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS processed_teams_messages (
        message_id TEXT PRIMARY KEY,
        created_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS wo_cro_assignments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        wo_id INTEGER NOT NULL,
        cro_id INTEGER NOT NULL,
        created_at TEXT DEFAULT (datetime('now')),
        UNIQUE(wo_id, cro_id),
        FOREIGN KEY (wo_id) REFERENCES work_orders(id) ON DELETE CASCADE,
        FOREIGN KEY (cro_id) REFERENCES users(id) ON DELETE CASCADE
      );

      -- Backfill wo_cro_assignments from assigned_cro_id if present
      INSERT OR IGNORE INTO wo_cro_assignments (wo_id, cro_id)
      SELECT id, assigned_cro_id FROM work_orders WHERE assigned_cro_id IS NOT NULL;

      -- Backfill wo_cro_assignments from LLC CRO assignments
      INSERT OR IGNORE INTO wo_cro_assignments (wo_id, cro_id)
      SELECT wo.id, lca.cro_id 
      FROM work_orders wo
      JOIN llc_cro_assignments lca ON wo.llc_id = lca.llc_id;
    `);

    const teamsMsgInfo = db.prepare('PRAGMA table_info(teams_messages)').all() as { name: string }[];
    const hasDeliveryStatus = teamsMsgInfo.some(col => col.name === 'delivery_status');
    if (!hasDeliveryStatus) {
      db.prepare('ALTER TABLE teams_messages ADD COLUMN delivery_status TEXT').run();
    }
    const hasDeliveryError = teamsMsgInfo.some(col => col.name === 'delivery_error');
    if (!hasDeliveryError) {
      db.prepare('ALTER TABLE teams_messages ADD COLUMN delivery_error TEXT').run();
    }

    const processedInfo = db.prepare('PRAGMA table_info(processed_teams_messages)').all() as { name: string }[];
    const hasLastModified = processedInfo.some(col => col.name === 'last_modified');
    if (!hasLastModified) {
      db.prepare('ALTER TABLE processed_teams_messages ADD COLUMN last_modified TEXT').run();
    }

    // Ensure work_orders table schema has work_type, invoice_amount, in_field_submitted and no restrictive check
    const woTableSql = (db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='work_orders'").get() as { sql: string } | undefined)?.sql || '';
    if (woTableSql.includes("CHECK(status IN") || !woTableSql.includes("work_type")) {
      db.pragma('foreign_keys = OFF');
      db.transaction(() => {
        db.exec(`
          CREATE TABLE IF NOT EXISTS work_orders_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            wo_number TEXT UNIQUE NOT NULL,
            address TEXT NOT NULL,
            client_id INTEGER NOT NULL,
            llc_id INTEGER,
            ppw TEXT,
            ppw_date TEXT,
            ppw_job_note_status TEXT,
            ppw_job_note_updated_at TEXT,
            work_type TEXT DEFAULT 'Bid Request',
            invoice_amount REAL,
            in_field_submitted INTEGER DEFAULT 0,
            created_date TEXT DEFAULT (datetime('now')),
            rfo_date TEXT,
            due_date TEXT,
            priority TEXT DEFAULT 'Medium',
            status TEXT DEFAULT 'Pending RFO',
            assigned_bdo_id INTEGER,
            assigned_cro_id INTEGER,
            assigned_by_id INTEGER,
            issue_type TEXT,
            rtv_at TEXT,
            created_at TEXT DEFAULT (datetime('now')),
            updated_at TEXT DEFAULT (datetime('now')),
            FOREIGN KEY (client_id) REFERENCES clients(id),
            FOREIGN KEY (llc_id) REFERENCES llcs(id),
            FOREIGN KEY (assigned_bdo_id) REFERENCES users(id),
            FOREIGN KEY (assigned_cro_id) REFERENCES users(id),
            FOREIGN KEY (assigned_by_id) REFERENCES users(id)
          );

          INSERT INTO work_orders_new (
            id, wo_number, address, client_id, llc_id, ppw, ppw_date,
            ppw_job_note_status, ppw_job_note_updated_at, created_date,
            rfo_date, due_date, priority, status, assigned_bdo_id,
            assigned_cro_id, assigned_by_id, issue_type, rtv_at,
            created_at, updated_at
          )
          SELECT 
            id, wo_number, address, client_id, llc_id, ppw, ppw_date,
            ppw_job_note_status, ppw_job_note_updated_at, created_date,
            rfo_date, due_date, priority, status, assigned_bdo_id,
            assigned_cro_id, assigned_by_id, issue_type, rtv_at,
            created_at, updated_at
          FROM work_orders;

          DROP TABLE work_orders;
          ALTER TABLE work_orders_new RENAME TO work_orders;
        `);
      })();
      db.pragma('foreign_keys = ON');
    }
    // Ensure users table schema allows 'SUPER_ADMIN' and 'OFFICER' roles
    const usersTableSql = (db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get() as { sql: string } | undefined)?.sql || '';
    if (usersTableSql.includes("CHECK(role IN") && (!usersTableSql.includes("'SUPER_ADMIN'") || !usersTableSql.includes("'OFFICER'"))) {
      db.pragma('foreign_keys = OFF');
      db.transaction(() => {
        db.exec(`
          CREATE TABLE IF NOT EXISTS users_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            email TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL,
            role TEXT NOT NULL CHECK(role IN ('SUPER_ADMIN', 'HOD', 'MANAGER', 'BDO_MANAGER', 'BDO', 'CRO', 'ACCOUNTS', 'OFFICER')),
            active INTEGER DEFAULT 1,
            created_at TEXT DEFAULT (datetime('now')),
            department TEXT DEFAULT 'ALL'
          );

          INSERT INTO users_new (id, name, email, password, role, active, created_at, department)
          SELECT id, name, email, password, role, active, created_at, COALESCE(department, 'ALL') FROM users;

          DROP TABLE users;
          ALTER TABLE users_new RENAME TO users;
        `);
      })();
      db.pragma('foreign_keys = ON');
    }

    // Ensure cro_teams and cro_team_members tables exist
    db.exec(`
      CREATE TABLE IF NOT EXISTS cro_teams (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        department TEXT NOT NULL DEFAULT 'PRESERVATION',
        description TEXT,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now')),
        UNIQUE(name, department)
      );

      CREATE TABLE IF NOT EXISTS cro_team_members (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        team_id INTEGER NOT NULL REFERENCES cro_teams(id) ON DELETE CASCADE,
        cro_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT DEFAULT (datetime('now')),
        UNIQUE(team_id, cro_id)
      );

      CREATE TABLE IF NOT EXISTS cro_team_clients (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        team_id INTEGER NOT NULL REFERENCES cro_teams(id) ON DELETE CASCADE,
        client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
        created_at TEXT DEFAULT (datetime('now')),
        UNIQUE(team_id, client_id)
      );
    `);

    // Ensure cro_teams table has department column and UNIQUE(name, department)
    const croTeamsSql = (db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='cro_teams'").get() as any)?.sql || '';
    if (croTeamsSql.includes('name TEXT NOT NULL UNIQUE') || !croTeamsSql.includes('department')) {
      db.exec(`
        PRAGMA foreign_keys = OFF;
        CREATE TABLE IF NOT EXISTS cro_teams_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          department TEXT NOT NULL DEFAULT 'PRESERVATION',
          description TEXT,
          created_at TEXT DEFAULT (datetime('now')),
          updated_at TEXT DEFAULT (datetime('now')),
          UNIQUE(name, department)
        );
        INSERT OR IGNORE INTO cro_teams_new (id, name, department, description, created_at, updated_at)
          SELECT id, name, 'PRESERVATION', description, created_at, updated_at FROM cro_teams;
        DROP TABLE cro_teams;
        ALTER TABLE cro_teams_new RENAME TO cro_teams;
        PRAGMA foreign_keys = ON;
      `);
    }

    // Ensure llcs table has team_id column
    const llcCols = db.prepare('PRAGMA table_info(llcs)').all() as { name: string }[];
    if (!llcCols.some(col => col.name === 'team_id')) {
      db.prepare('ALTER TABLE llcs ADD COLUMN team_id INTEGER REFERENCES cro_teams(id)').run();
    }

    // Ensure work_orders table has assigned_team_id column
    const currentWoCols = db.prepare('PRAGMA table_info(work_orders)').all() as { name: string }[];
    if (!currentWoCols.some(col => col.name === 'assigned_team_id')) {
      db.prepare('ALTER TABLE work_orders ADD COLUMN assigned_team_id INTEGER REFERENCES cro_teams(id)').run();
    }

    // Backfill assigned_team_id from llcs where available
    db.exec(`
      UPDATE work_orders
      SET assigned_team_id = (SELECT l.team_id FROM llcs l WHERE l.id = work_orders.llc_id)
      WHERE assigned_team_id IS NULL AND llc_id IS NOT NULL AND (SELECT l.team_id FROM llcs l WHERE l.id = work_orders.llc_id) IS NOT NULL;
    `);

    // Ensure departments table exists and seed the 3 initial departments
    db.exec(`
      CREATE TABLE IF NOT EXISTS departments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        short_name TEXT NOT NULL,
        description TEXT,
        icon TEXT DEFAULT '📁',
        color TEXT DEFAULT '#3b82f6',
        active INTEGER DEFAULT 1,
        created_at TEXT DEFAULT (datetime('now'))
      );

      INSERT OR IGNORE INTO departments (code, name, short_name, description, icon, color)
      VALUES 
        ('PRESERVATION', 'Preservation', 'Preservation', 'Property preservation, field work orders, inspections, PPW & repairs', '🏚️', '#3b82f6'),
        ('RESIDENTIAL_DEVELOPMENT', 'Residential Development (RD)', 'Residential Dev (RD)', 'Residential construction, remodeling, developments & housing builds', '🏡', '#10b981'),
        ('COMMERCIAL', 'Commercial', 'Commercial', 'Commercial contracting, tenant improvements & commercial property builds', '🏢', '#8b5cf6'),
        ('IT_SYSTEMS', 'IT & Systems', 'IT & Systems', 'IT operations, systems administration, internal automations & tech infrastructure', '💻', '#06b6d4');
    `);

    // Ensure departments table has hod_name and hod_email columns
    const deptColList = db.prepare('PRAGMA table_info(departments)').all() as { name: string }[];
    if (!deptColList.some(col => col.name === 'hod_name')) {
      db.prepare("ALTER TABLE departments ADD COLUMN hod_name TEXT").run();
    }
    if (!deptColList.some(col => col.name === 'hod_email')) {
      db.prepare("ALTER TABLE departments ADD COLUMN hod_email TEXT").run();
    }
    db.prepare(`
      INSERT OR IGNORE INTO departments (code, name, short_name, description, icon, color, hod_name, hod_email)
      VALUES ('IT_SYSTEMS', 'IT & Systems', 'IT & Systems', 'IT operations, systems administration, internal automations & tech infrastructure', '💻', '#06b6d4', 'Anik Siddiki', 'anik@winbridgebd.com')
    `).run();
    db.prepare("UPDATE departments SET hod_name = 'Simon Boliver', hod_email = 'simon@winbridgebd.com' WHERE code = 'PRESERVATION'").run();
    db.prepare("UPDATE departments SET hod_name = 'Rafael Rodrigueze', hod_email = 'rafael@winbridgebd.com' WHERE code = 'RESIDENTIAL_DEVELOPMENT'").run();
    db.prepare("UPDATE departments SET hod_name = 'Don Smith', hod_email = 'don@winbridgebd.com' WHERE code = 'COMMERCIAL'").run();
    db.prepare("UPDATE departments SET hod_name = 'Anik Siddiki', hod_email = 'anik@winbridgebd.com', description = 'IT operations, systems administration, internal automations & tech infrastructure', icon = '💻', color = '#06b6d4' WHERE code = 'IT_SYSTEMS'").run();

    // Ensure work_orders table has department column
    const woColList = db.prepare('PRAGMA table_info(work_orders)').all() as { name: string }[];
    if (!woColList.some(col => col.name === 'department')) {
      db.prepare("ALTER TABLE work_orders ADD COLUMN department TEXT DEFAULT 'PRESERVATION'").run();
      db.prepare("UPDATE work_orders SET department = 'PRESERVATION' WHERE department IS NULL").run();
    }

    // Ensure work_orders table has RD pipeline columns
    const rdCols = [
      { name: 'rd_stage', type: "TEXT DEFAULT 'Imported'" },
      { name: 'vendor_name', type: 'TEXT' },
      { name: 'vendor_phone', type: 'TEXT' },
      { name: 'vendor_got_resident_info', type: 'INTEGER DEFAULT 0' },
      { name: 'resident_name', type: 'TEXT' },
      { name: 'resident_phone', type: 'TEXT' },
      { name: 'resident_status', type: "TEXT DEFAULT 'Pending'" },
      { name: 'resident_unresponsive_since', type: 'TEXT' },
      { name: 'scheduled_date', type: 'TEXT' },
      { name: 'scheduled_time', type: 'TEXT' },
      { name: 'vendor_at_property', type: 'INTEGER DEFAULT 0' },
      { name: 'vendor_arrived_at', type: 'TEXT' },
      { name: 'photos_uploaded', type: 'INTEGER DEFAULT 0' },
      { name: 'photos_count', type: 'INTEGER DEFAULT 0' },
      { name: 'photos_notes', type: 'TEXT' },
      { name: 'qc_done', type: 'INTEGER DEFAULT 0' },
      { name: 'qc_done_at', type: 'TEXT' },
      { name: 'qc_notes', type: 'TEXT' },
      { name: 'work_completed_at', type: 'TEXT' },
      { name: 'submitted_at', type: 'TEXT' },
      { name: 'invoice_notes', type: 'TEXT' },
      { name: 'cancellation_status', type: 'TEXT' },
      { name: 'cancellation_reason', type: 'TEXT' },
      { name: 'cancellation_requested_by', type: 'INTEGER' },
      { name: 'cancellation_requested_at', type: 'TEXT' }
    ];

    for (const c of rdCols) {
      if (!woColList.some(col => col.name === c.name)) {
        db.prepare(`ALTER TABLE work_orders ADD COLUMN ${c.name} ${c.type}`).run();
      }
    }

    // Ensure work_orders table has Preservation financial and bid tracking columns
    const presCols = [
      { name: 'contractor_payment', type: 'REAL' },
      { name: 'client_invoice_amount', type: 'REAL' },
      { name: 'bid_count', type: 'INTEGER' },
      { name: 'bid_amount', type: 'REAL' },
    ];
    for (const col of presCols) {
      if (!woColList.some(c => c.name === col.name)) {
        db.prepare(`ALTER TABLE work_orders ADD COLUMN ${col.name} ${col.type}`).run();
      }
    }
    // Backfill client_invoice_amount from invoice_amount where available
    db.prepare(`UPDATE work_orders SET client_invoice_amount = invoice_amount WHERE client_invoice_amount IS NULL AND invoice_amount IS NOT NULL`).run();

    // Ensure users table has department column
    const userColList = db.prepare('PRAGMA table_info(users)').all() as { name: string }[];
    if (!userColList.some(col => col.name === 'department')) {
      db.prepare("ALTER TABLE users ADD COLUMN department TEXT DEFAULT 'ALL'").run();
      db.prepare("UPDATE users SET department = 'ALL' WHERE department IS NULL").run();
    }

    // Ensure teams_messages table has department column
    const teamsColList = db.prepare('PRAGMA table_info(teams_messages)').all() as { name: string }[];
    if (!teamsColList.some(col => col.name === 'department')) {
      db.prepare("ALTER TABLE teams_messages ADD COLUMN department TEXT DEFAULT 'PRESERVATION'").run();
      db.prepare("UPDATE teams_messages SET department = 'PRESERVATION' WHERE department IS NULL").run();
    }
    // Closed Residential work orders: exact financial corrections require review.
    db.exec(`
      CREATE TABLE IF NOT EXISTS rd_financial_edit_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        wo_id INTEGER NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
        field_name TEXT NOT NULL CHECK(field_name IN ('invoice_amount', 'contractor_payment', 'client_invoice_amount')),
        old_amount REAL,
        proposed_amount REAL NOT NULL CHECK(proposed_amount >= 0),
        reason TEXT NOT NULL,
        requested_by_id INTEGER NOT NULL REFERENCES users(id),
        status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')),
        reviewed_by_id INTEGER REFERENCES users(id),
        review_notes TEXT,
        reviewed_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_rd_financial_edit_pending
        ON rd_financial_edit_requests(wo_id, field_name) WHERE status = 'PENDING';
      CREATE INDEX IF NOT EXISTS idx_rd_financial_edit_wo
        ON rd_financial_edit_requests(wo_id, created_at);
    `);

    // Upgrade existing rd_financial_edit_requests table CHECK constraint to allow client_invoice_amount
    const rdFinDdl = db.prepare(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'rd_financial_edit_requests'"
    ).get() as { sql?: string } | undefined;
    if (rdFinDdl?.sql && !rdFinDdl.sql.includes("'client_invoice_amount'")) {
      db.pragma('foreign_keys = OFF');
      try {
        db.transaction(() => {
          db.exec(`
            CREATE TABLE rd_financial_edit_requests_new (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              wo_id INTEGER NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
              field_name TEXT NOT NULL CHECK(field_name IN ('invoice_amount', 'contractor_payment', 'client_invoice_amount')),
              old_amount REAL,
              proposed_amount REAL NOT NULL CHECK(proposed_amount >= 0),
              reason TEXT NOT NULL,
              requested_by_id INTEGER NOT NULL REFERENCES users(id),
              status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')),
              reviewed_by_id INTEGER REFERENCES users(id),
              review_notes TEXT,
              reviewed_at TEXT,
              created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            INSERT INTO rd_financial_edit_requests_new (
              id, wo_id, field_name, old_amount, proposed_amount, reason,
              requested_by_id, status, reviewed_by_id, review_notes, reviewed_at, created_at
            )
            SELECT
              id, wo_id, field_name, old_amount, proposed_amount, reason,
              requested_by_id, status, reviewed_by_id, review_notes, reviewed_at, created_at
            FROM rd_financial_edit_requests;
            DROP TABLE rd_financial_edit_requests;
            ALTER TABLE rd_financial_edit_requests_new RENAME TO rd_financial_edit_requests;
            CREATE UNIQUE INDEX IF NOT EXISTS idx_rd_financial_edit_pending
              ON rd_financial_edit_requests(wo_id, field_name) WHERE status = 'PENDING';
            CREATE INDEX IF NOT EXISTS idx_rd_financial_edit_wo
              ON rd_financial_edit_requests(wo_id, created_at);
          `);
        })();
      } finally {
        db.pragma('foreign_keys = ON');
      }
    }

    // Backfill Residential client_invoice_amount from invoice_amount when unset
    db.prepare(`
      UPDATE work_orders
      SET client_invoice_amount = invoice_amount
      WHERE department = 'RESIDENTIAL_DEVELOPMENT'
        AND client_invoice_amount IS NULL
        AND invoice_amount IS NOT NULL
    `).run();

    // Table for RD Stage Revert / Rollback Requests
    db.exec(`
      CREATE TABLE IF NOT EXISTS rd_stage_revert_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        wo_id INTEGER NOT NULL,
        requested_by_id INTEGER NOT NULL,
        current_stage TEXT NOT NULL,
        target_stage TEXT NOT NULL,
        reason TEXT NOT NULL,
        status TEXT DEFAULT 'PENDING' CHECK(status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')),
        reviewed_by_id INTEGER,
        reviewed_at TEXT,
        review_notes TEXT,
        created_at TEXT DEFAULT (datetime('now', '-5 hours')),
        updated_at TEXT DEFAULT (datetime('now', '-5 hours')),
        FOREIGN KEY (wo_id) REFERENCES work_orders(id) ON DELETE CASCADE,
        FOREIGN KEY (requested_by_id) REFERENCES users(id),
        FOREIGN KEY (reviewed_by_id) REFERENCES users(id)
      );

      CREATE INDEX IF NOT EXISTS idx_rd_stage_revert_wo ON rd_stage_revert_requests(wo_id, status);
      CREATE INDEX IF NOT EXISTS idx_rd_stage_revert_status ON rd_stage_revert_requests(status);

      CREATE TABLE IF NOT EXISTS wo_cancellation_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        wo_id INTEGER NOT NULL,
        requested_by_id INTEGER NOT NULL,
        current_status TEXT NOT NULL,
        reason TEXT NOT NULL,
        status TEXT DEFAULT 'PENDING' CHECK(status IN ('PENDING', 'APPROVED', 'REINSTATED', 'REJECTED')),
        reviewed_by_id INTEGER,
        reviewed_at TEXT,
        review_notes TEXT,
        created_at TEXT DEFAULT (datetime('now', '-5 hours')),
        updated_at TEXT DEFAULT (datetime('now', '-5 hours')),
        FOREIGN KEY (wo_id) REFERENCES work_orders(id) ON DELETE CASCADE,
        FOREIGN KEY (requested_by_id) REFERENCES users(id),
        FOREIGN KEY (reviewed_by_id) REFERENCES users(id)
      );

      CREATE INDEX IF NOT EXISTS idx_wo_cancellation_wo ON wo_cancellation_requests(wo_id, status);
      CREATE INDEX IF NOT EXISTS idx_wo_cancellation_status ON wo_cancellation_requests(status);
    `);

    // Ensure clients and llcs have department column and composite unique constraint UNIQUE(name, department)
    const clientsSql = (db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='clients'").get() as { sql: string } | undefined)?.sql || '';
    if (clientsSql.includes('name TEXT NOT NULL UNIQUE') || !clientsSql.includes('department')) {
      db.exec(`
        PRAGMA foreign_keys = OFF;
        CREATE TABLE IF NOT EXISTS clients_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          department TEXT NOT NULL DEFAULT 'PRESERVATION',
          created_at TEXT DEFAULT (datetime('now')),
          UNIQUE(name, department)
        );
        INSERT OR IGNORE INTO clients_new (id, name, department, created_at)
          SELECT id, name, COALESCE(department, 'PRESERVATION'), created_at FROM clients;
        DROP TABLE clients;
        ALTER TABLE clients_new RENAME TO clients;

        CREATE TABLE IF NOT EXISTS llcs_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          department TEXT NOT NULL DEFAULT 'PRESERVATION',
          team_id INTEGER REFERENCES cro_teams(id),
          created_at TEXT DEFAULT (datetime('now')),
          UNIQUE(name, department)
        );
        INSERT OR IGNORE INTO llcs_new (id, name, department, team_id, created_at)
          SELECT id, name, COALESCE(department, 'PRESERVATION'), team_id, created_at FROM llcs;
        DROP TABLE llcs;
        ALTER TABLE llcs_new RENAME TO llcs;
        PRAGMA foreign_keys = ON;
      `);
    }

    // Contractors & Permits tables for Residential Development
    db.exec(`
      CREATE TABLE IF NOT EXISTS rd_contractors (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        trade TEXT NOT NULL,
        llc_id INTEGER REFERENCES llcs(id),
        lead_contact TEXT,
        phone TEXT,
        email TEXT,
        active_sites INTEGER DEFAULT 0,
        rating REAL DEFAULT 5.0,
        insurance_status TEXT DEFAULT 'Verified',
        notes TEXT,
        department TEXT NOT NULL DEFAULT 'RESIDENTIAL_DEVELOPMENT',
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS rd_permits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        permit_no TEXT NOT NULL,
        project TEXT NOT NULL,
        type TEXT NOT NULL,
        status TEXT DEFAULT 'Under Review',
        llc_id INTEGER REFERENCES llcs(id),
        authority TEXT,
        submitted TEXT,
        target TEXT,
        notes TEXT,
        department TEXT NOT NULL DEFAULT 'RESIDENTIAL_DEVELOPMENT',
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      );
    `);

    // Ensure rd_contractors has llc_id, payment_method, payment_details columns
    const rdContractorCols = db.prepare('PRAGMA table_info(rd_contractors)').all() as { name: string }[];
    if (!rdContractorCols.some(col => col.name === 'llc_id')) {
      db.prepare('ALTER TABLE rd_contractors ADD COLUMN llc_id INTEGER REFERENCES llcs(id)').run();
    }
    if (!rdContractorCols.some(col => col.name === 'payment_method')) {
      db.prepare("ALTER TABLE rd_contractors ADD COLUMN payment_method TEXT DEFAULT 'Zelle'").run();
    }
    if (!rdContractorCols.some(col => col.name === 'payment_details')) {
      db.prepare('ALTER TABLE rd_contractors ADD COLUMN payment_details TEXT').run();
    }

    // Ensure rd_permits has llc_id column
    const rdPermitCols = db.prepare('PRAGMA table_info(rd_permits)').all() as { name: string }[];
    if (!rdPermitCols.some(col => col.name === 'llc_id')) {
      db.prepare('ALTER TABLE rd_permits ADD COLUMN llc_id INTEGER REFERENCES llcs(id)').run();
    }

    // Ensure llcs table has owner_name, owner_email, and llc_email columns
    const llcColsUpdated = db.prepare('PRAGMA table_info(llcs)').all() as { name: string }[];
    if (!llcColsUpdated.some(col => col.name === 'owner_name')) {
      db.prepare('ALTER TABLE llcs ADD COLUMN owner_name TEXT').run();
    }
    if (!llcColsUpdated.some(col => col.name === 'owner_email')) {
      db.prepare('ALTER TABLE llcs ADD COLUMN owner_email TEXT').run();
    }
    if (!llcColsUpdated.some(col => col.name === 'llc_email')) {
      db.prepare('ALTER TABLE llcs ADD COLUMN llc_email TEXT').run();
    }
    if (!llcColsUpdated.find(c => c.name === 'discount_rate')) {
      db.prepare('ALTER TABLE llcs ADD COLUMN discount_rate REAL').run();
    }
    if (!llcColsUpdated.some(col => col.name === 'ppw_automation_enabled')) {
      db.prepare('ALTER TABLE llcs ADD COLUMN ppw_automation_enabled INTEGER NOT NULL DEFAULT 0').run();
    }
    if (!llcColsUpdated.some(col => col.name === 'ppw_webhook_url')) {
      db.prepare('ALTER TABLE llcs ADD COLUMN ppw_webhook_url TEXT').run();
    }
    if (!llcColsUpdated.some(col => col.name === 'ppw_api_key')) {
      db.prepare('ALTER TABLE llcs ADD COLUMN ppw_api_key TEXT').run();
    }

    // Ensure work_orders table has resident_notes, visit reschedule, issue tracking, onsite job, and client pay date columns
    const woColsUpdated = db.prepare('PRAGMA table_info(work_orders)').all() as { name: string }[];
    const newWoCols = [
      { name: 'resident_notes', type: 'TEXT' },
      { name: 'reschedule_count', type: 'INTEGER DEFAULT 0' },
      { name: 'last_rescheduled_at', type: 'TEXT' },
      { name: 'last_rescheduled_reason', type: 'TEXT' },
      { name: 'is_issue', type: 'INTEGER DEFAULT 0' },
      { name: 'issue_reason', type: 'TEXT' },
      { name: 'issue_raised_at', type: 'TEXT' },
      { name: 'issue_raised_by', type: 'INTEGER' },
      { name: 'issue_resolved_at', type: 'TEXT' },
      { name: 'issue_resolved_by', type: 'INTEGER' },
      { name: 'issue_resolved_comment', type: 'TEXT' },
      { name: 'is_onsite_job', type: 'INTEGER DEFAULT 0' },
      { name: 'onsite_declared_at', type: 'TEXT' },
      { name: 'onsite_notes', type: 'TEXT' },
      { name: 'client_pay_date', type: 'TEXT' },
      { name: 'client_pay_date_type', type: "TEXT DEFAULT 'EXPECTED'" },
      { name: 'client_pay_date_notes', type: 'TEXT' },
      { name: 'client_pay_date_updated_by', type: 'INTEGER' },
      { name: 'client_pay_date_updated_at', type: 'TEXT' },
      { name: 'parent_wo_id', type: 'INTEGER REFERENCES work_orders(id) ON DELETE SET NULL' },
      { name: 'child_scope', type: 'TEXT' },
    ];
    for (const c of newWoCols) {
      if (!woColsUpdated.some(col => col.name === c.name)) {
        db.prepare(`ALTER TABLE work_orders ADD COLUMN ${c.name} ${c.type}`).run();
      }
    }
    db.prepare('CREATE INDEX IF NOT EXISTS idx_wo_parent_id ON work_orders(parent_wo_id)').run();

    // Create tables for Multiple Contractors, Visit Reschedules, Phone Sells, Payment Requests, and Email Logs
    db.exec(`
      CREATE TABLE IF NOT EXISTS wo_contractors (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        wo_id INTEGER NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
        contractor_id INTEGER REFERENCES rd_contractors(id) ON DELETE SET NULL,
        name TEXT NOT NULL,
        trade TEXT,
        phone TEXT,
        email TEXT,
        assigned_at TEXT DEFAULT (datetime('now')),
        notes TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_wo_contractors_wo ON wo_contractors(wo_id);

      CREATE TABLE IF NOT EXISTS wo_visit_schedules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        wo_id INTEGER NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
        contractor_id INTEGER,
        contractor_name TEXT,
        scheduled_date TEXT NOT NULL,
        scheduled_time TEXT,
        reschedule_reason TEXT,
        rescheduled_by_id INTEGER REFERENCES users(id),
        rescheduled_by_name TEXT,
        status TEXT DEFAULT 'Scheduled' CHECK(status IN ('Scheduled', 'Completed', 'Rescheduled', 'Cancelled')),
        created_at TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_wo_schedules_wo ON wo_visit_schedules(wo_id);

      CREATE TABLE IF NOT EXISTS wo_phone_sells (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        wo_id INTEGER NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
        cro_id INTEGER NOT NULL REFERENCES users(id),
        cro_name TEXT,
        transaction_type TEXT DEFAULT 'sell' CHECK(transaction_type IN ('buy', 'sell')),
        item_name TEXT NOT NULL,
        description TEXT,
        amount REAL NOT NULL,
        receipt_number TEXT,
        receipt_url TEXT,
        receipt_notes TEXT,
        buyer_seller_name TEXT,
        buyer_seller_contact TEXT,
        stage_at_sale TEXT,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_wo_phone_sells_wo ON wo_phone_sells(wo_id);

      CREATE TABLE IF NOT EXISTS payment_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        wo_id INTEGER NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
        requested_by_id INTEGER NOT NULL REFERENCES users(id),
        category TEXT NOT NULL CHECK(category IN ('Advance payment', 'Partial payment', 'Final Payment')),
        amount REAL NOT NULL,
        payee_type TEXT DEFAULT 'Contractor' CHECK(payee_type IN ('Contractor', 'Vendor', 'Material/Supply', 'Other')),
        payee_name TEXT NOT NULL,
        payment_method TEXT,
        payment_details TEXT,
        notes TEXT,
        status TEXT DEFAULT 'QUEUED' CHECK(status IN ('QUEUED', 'PROCESSED', 'APPROVED', 'REJECTED', 'PAID')),
        batch_id TEXT,
        processed_by_id INTEGER REFERENCES users(id),
        processed_at TEXT,
        accounting_notes TEXT,
        email_sent INTEGER DEFAULT 0,
        email_sent_at TEXT,
        email_recipient TEXT,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_payment_requests_wo ON payment_requests(wo_id);
      CREATE INDEX IF NOT EXISTS idx_payment_requests_status ON payment_requests(status);

      CREATE TABLE IF NOT EXISTS email_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        batch_id TEXT,
        wo_id INTEGER,
        sender_email TEXT NOT NULL,
        recipient_email TEXT NOT NULL,
        cc_email TEXT,
        subject TEXT NOT NULL,
        body_text TEXT NOT NULL,
        body_html TEXT,
        status TEXT DEFAULT 'SENT',
        sent_at TEXT DEFAULT (datetime('now')),
        error_message TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_email_logs_batch ON email_logs(batch_id);
      CREATE INDEX IF NOT EXISTS idx_email_logs_wo ON email_logs(wo_id);
    `);

    // Ensure wo_phone_sells has receipt_filename column
    const psColsUpdated = db.prepare('PRAGMA table_info(wo_phone_sells)').all() as { name: string }[];
    if (!psColsUpdated.some(col => col.name === 'receipt_filename')) {
      db.prepare('ALTER TABLE wo_phone_sells ADD COLUMN receipt_filename TEXT').run();
    }

    // Ensure wo_contractors has is_primary, role, and preservation_contractor_id columns
    const woContractorCols = db.prepare('PRAGMA table_info(wo_contractors)').all() as { name: string }[];
    if (!woContractorCols.some(col => col.name === 'is_primary')) {
      db.prepare('ALTER TABLE wo_contractors ADD COLUMN is_primary INTEGER DEFAULT 0').run();
    }
    if (!woContractorCols.some(col => col.name === 'role')) {
      db.prepare('ALTER TABLE wo_contractors ADD COLUMN role TEXT').run();
    }
    if (!woContractorCols.some(col => col.name === 'preservation_contractor_id')) {
      db.prepare('ALTER TABLE wo_contractors ADD COLUMN preservation_contractor_id INTEGER REFERENCES preservation_contractors(id) ON DELETE SET NULL').run();
    }

    // Ensure work_orders has initial_due_date, ecd_date, ecd_comment, material_cost, contractor_payment_manual_comment
    const woCols = db.prepare('PRAGMA table_info(work_orders)').all() as { name: string }[];
    if (!woCols.some(col => col.name === 'initial_due_date')) {
      db.prepare('ALTER TABLE work_orders ADD COLUMN initial_due_date TEXT DEFAULT NULL').run();
      db.prepare('UPDATE work_orders SET initial_due_date = due_date WHERE initial_due_date IS NULL AND due_date IS NOT NULL').run();
    }
    if (!woCols.some(col => col.name === 'ecd_date')) {
      db.prepare('ALTER TABLE work_orders ADD COLUMN ecd_date TEXT DEFAULT NULL').run();
    }
    if (!woCols.some(col => col.name === 'ecd_comment')) {
      db.prepare('ALTER TABLE work_orders ADD COLUMN ecd_comment TEXT DEFAULT NULL').run();
    }
    if (!woCols.some(col => col.name === 'material_cost')) {
      db.prepare('ALTER TABLE work_orders ADD COLUMN material_cost REAL DEFAULT 0').run();
    }
    if (!woCols.some(col => col.name === 'contractor_payment_manual_comment')) {
      db.prepare('ALTER TABLE work_orders ADD COLUMN contractor_payment_manual_comment TEXT DEFAULT NULL').run();
    }
    if (!woCols.some(col => col.name === 'state')) {
      db.prepare('ALTER TABLE work_orders ADD COLUMN state TEXT DEFAULT NULL').run();
      db.prepare('CREATE INDEX IF NOT EXISTS idx_wo_state ON work_orders(state)').run();
    }
    if (!woCols.some(col => col.name === 'expected_margin')) {
      db.prepare('ALTER TABLE work_orders ADD COLUMN expected_margin REAL DEFAULT NULL').run();
    }
    if (!woCols.some(col => col.name === 'resident_info')) {
      db.prepare('ALTER TABLE work_orders ADD COLUMN resident_info TEXT DEFAULT NULL').run();
    }
    if (!woCols.some(col => col.name === 'wo_item_details')) {
      db.prepare('ALTER TABLE work_orders ADD COLUMN wo_item_details TEXT DEFAULT NULL').run();
    }
    try {
      const missingStateRows = db.prepare("SELECT id, address FROM work_orders WHERE state IS NULL AND address IS NOT NULL AND length(trim(address)) > 0").all() as { id: number; address: string }[];
      if (missingStateRows.length > 0) {
        const updateStmt = db.prepare("UPDATE work_orders SET state = ? WHERE id = ?");
        const updateMany = db.transaction((rows: { id: number; address: string }[]) => {
          for (const row of rows) {
            const st = extractStateFromAddress(row.address);
            if (st) {
              updateStmt.run(st, row.id);
            }
          }
        });
        updateMany(missingStateRows);
      }
    } catch (e) {
      console.warn('[DB Migration] State backfill note:', e);
    }

    // Client Representatives table
    db.exec(`
      CREATE TABLE IF NOT EXISTS client_representatives (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        email TEXT,
        phone TEXT,
        role_or_title TEXT,
        notes TEXT,
        created_by INTEGER REFERENCES users(id),
        created_at TEXT DEFAULT (datetime('now', '-5 hours')),
        updated_at TEXT DEFAULT (datetime('now', '-5 hours'))
      );
      CREATE INDEX IF NOT EXISTS idx_client_reps_client ON client_representatives(client_id);
    `);

    // LLC Compliance Documents table
    db.exec(`
      CREATE TABLE IF NOT EXISTS llc_documents (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        llc_id INTEGER NOT NULL REFERENCES llcs(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        document_type TEXT NOT NULL,
        file_name TEXT NOT NULL,
        file_url TEXT NOT NULL,
        file_size INTEGER DEFAULT 0,
        mime_type TEXT,
        uploaded_by_id INTEGER REFERENCES users(id),
        uploaded_by_name TEXT,
        notes TEXT,
        created_at TEXT DEFAULT (datetime('now', '-5 hours')),
        updated_at TEXT DEFAULT (datetime('now', '-5 hours'))
      );
      CREATE INDEX IF NOT EXISTS idx_llc_docs_llc_id ON llc_documents(llc_id);
    `);

    // Preservation Contractors & Crews table (Scoped by LLC; only HOD/Manager can see all, CRO sees only assigned LLC crews)
    db.exec(`
      CREATE TABLE IF NOT EXISTS preservation_contractors (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        llc_id INTEGER NOT NULL REFERENCES llcs(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        phone TEXT,
        address TEXT,
        vendor_packet_url TEXT,
        vendor_packet_name TEXT,
        vendor_packet_size INTEGER DEFAULT 0,
        vendor_packet_uploaded_at TEXT,
        status TEXT DEFAULT 'Active',
        notes TEXT,
        department TEXT NOT NULL DEFAULT 'PRESERVATION',
        created_by_id INTEGER REFERENCES users(id),
        created_by_name TEXT,
        created_at TEXT DEFAULT (datetime('now', '-5 hours')),
        updated_at TEXT DEFAULT (datetime('now', '-5 hours'))
      );
      CREATE INDEX IF NOT EXISTS idx_pres_contractors_llc ON preservation_contractors(llc_id);
      CREATE INDEX IF NOT EXISTS idx_pres_contractors_status ON preservation_contractors(status);
    `);

    // Ensure preservation_contractors has latitude and longitude columns
    const presContractorCols = db.prepare('PRAGMA table_info(preservation_contractors)').all() as { name: string }[];
    if (!presContractorCols.some(col => col.name === 'latitude')) {
      db.prepare('ALTER TABLE preservation_contractors ADD COLUMN latitude REAL').run();
    }
    if (!presContractorCols.some(col => col.name === 'longitude')) {
      db.prepare('ALTER TABLE preservation_contractors ADD COLUMN longitude REAL').run();
    }

    // Ensure llc_client_discounts table exists for client-specific discounts per LLC
    db.exec(`
      CREATE TABLE IF NOT EXISTS llc_client_discounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        llc_id INTEGER NOT NULL REFERENCES llcs(id) ON DELETE CASCADE,
        client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
        discount_rate REAL NOT NULL DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now', '-5 hours')),
        updated_at TEXT DEFAULT (datetime('now', '-5 hours')),
        UNIQUE(llc_id, client_id)
      );
      CREATE INDEX IF NOT EXISTS idx_llc_client_disc_llc ON llc_client_discounts(llc_id);
      CREATE INDEX IF NOT EXISTS idx_llc_client_disc_client ON llc_client_discounts(client_id);
    `);

    // Ensure wo_comments has PPW automation tracking columns
    const commentCols = db.prepare('PRAGMA table_info(wo_comments)').all() as { name: string }[];
    if (!commentCols.some(col => col.name === 'ppw_sync_status')) {
      db.prepare("ALTER TABLE wo_comments ADD COLUMN ppw_sync_status TEXT DEFAULT 'skipped'").run();
    }
    if (!commentCols.some(col => col.name === 'ppw_sync_at')) {
      db.prepare('ALTER TABLE wo_comments ADD COLUMN ppw_sync_at TEXT').run();
    }
    if (!commentCols.some(col => col.name === 'ppw_sync_response')) {
      db.prepare('ALTER TABLE wo_comments ADD COLUMN ppw_sync_response TEXT').run();
    }

    // Ensure ppw_automation_logs table exists for tracking outbound PPW note pushes
    db.exec(`
      CREATE TABLE IF NOT EXISTS ppw_automation_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        wo_id INTEGER NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
        comment_id INTEGER REFERENCES wo_comments(id) ON DELETE SET NULL,
        llc_id INTEGER REFERENCES llcs(id) ON DELETE SET NULL,
        wo_number TEXT,
        llc_name TEXT,
        endpoint_url TEXT NOT NULL,
        request_payload TEXT,
        response_status INTEGER,
        response_body TEXT,
        success INTEGER NOT NULL DEFAULT 0,
        error_message TEXT,
        created_at TEXT DEFAULT (datetime('now', '-5 hours'))
      );
      CREATE INDEX IF NOT EXISTS idx_ppw_logs_wo ON ppw_automation_logs(wo_id);
      CREATE INDEX IF NOT EXISTS idx_ppw_logs_created ON ppw_automation_logs(created_at);
      CREATE INDEX IF NOT EXISTS idx_wo_comments_wo_id ON wo_comments(wo_id);
      CREATE INDEX IF NOT EXISTS idx_wo_comments_sync ON wo_comments(ppw_sync_status);
    `);

    // Migrate legacy 'No Charge in V360' status to 'Submitted & No charge on V360' (Preservation)
    db.prepare(`
      UPDATE work_orders
      SET status = 'Submitted & No charge on V360'
      WHERE status = 'No Charge in V360' AND (department = 'PRESERVATION' OR department IS NULL)
    `).run();
    db.prepare(`
      UPDATE wo_history
      SET old_status = 'Submitted & No charge on V360'
      WHERE old_status = 'No Charge in V360'
    `).run();
    db.prepare(`
      UPDATE wo_history
      SET new_status = 'Submitted & No charge on V360'
      WHERE new_status = 'No Charge in V360'
    `).run();
    db.prepare(`
      UPDATE wo_cancellation_requests
      SET current_status = 'Submitted & No charge on V360'
      WHERE current_status = 'No Charge in V360'
    `).run();

    // Ensure it_tasks and it_task_comments tables exist for Multi-Department Planning & Kanban
    db.exec(`
      CREATE TABLE IF NOT EXISTS it_tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        description TEXT,
        status TEXT NOT NULL DEFAULT 'TODO' CHECK(status IN ('TODO', 'IN_PROGRESS', 'REVIEW', 'DONE')),
        priority TEXT NOT NULL DEFAULT 'Medium' CHECK(priority IN ('Low', 'Medium', 'High', 'Urgent')),
        assigned_to_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_by_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        due_date TEXT,
        position INTEGER NOT NULL DEFAULT 0,
        tags TEXT,
        department TEXT NOT NULL DEFAULT 'IT_SYSTEMS',
        created_at TEXT DEFAULT (datetime('now', '-5 hours')),
        updated_at TEXT DEFAULT (datetime('now', '-5 hours')),
        completed_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_it_tasks_status ON it_tasks(status);
      CREATE INDEX IF NOT EXISTS idx_it_tasks_assigned ON it_tasks(assigned_to_id);
      CREATE INDEX IF NOT EXISTS idx_it_tasks_dept ON it_tasks(department);

      CREATE TABLE IF NOT EXISTS it_task_comments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id INTEGER NOT NULL REFERENCES it_tasks(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        comment TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now', '-5 hours'))
      );
      CREATE INDEX IF NOT EXISTS idx_it_task_comments_task ON it_task_comments(task_id);
    `);

    // Ensure department column exists in it_tasks (for existing databases)
    const itTaskCols = db.prepare('PRAGMA table_info(it_tasks)').all() as { name: string }[];
    if (!itTaskCols.some(col => col.name === 'department')) {
      db.prepare("ALTER TABLE it_tasks ADD COLUMN department TEXT NOT NULL DEFAULT 'IT_SYSTEMS'").run();
      db.prepare("CREATE INDEX IF NOT EXISTS idx_it_tasks_dept ON it_tasks(department)").run();
    }

    // Ensure Executive AI Analytics tables exist
    db.exec(`
      CREATE TABLE IF NOT EXISTS ai_analytics_threads (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        department TEXT NOT NULL DEFAULT 'PRESERVATION',
        title TEXT NOT NULL,
        is_pinned INTEGER NOT NULL DEFAULT 0,
        pinned_title TEXT,
        created_at TEXT DEFAULT (datetime('now', '-5 hours')),
        updated_at TEXT DEFAULT (datetime('now', '-5 hours'))
      );
      CREATE INDEX IF NOT EXISTS idx_ai_analytics_threads_user ON ai_analytics_threads(user_id, is_pinned);
      CREATE INDEX IF NOT EXISTS idx_ai_analytics_threads_dept ON ai_analytics_threads(department);

      CREATE TABLE IF NOT EXISTS ai_analytics_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        thread_id INTEGER NOT NULL REFERENCES ai_analytics_threads(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK(role IN ('user', 'assistant', 'system')),
        content TEXT NOT NULL,
        sql_query TEXT,
        chart_config TEXT,
        query_data TEXT,
        execution_time_ms INTEGER,
        error TEXT,
        created_at TEXT DEFAULT (datetime('now', '-5 hours'))
      );
      CREATE INDEX IF NOT EXISTS idx_ai_analytics_messages_thread ON ai_analytics_messages(thread_id, created_at);
    `);

    // Ensure System-Wide Multi-Department Notifications tables, trigger, and initial backfill exist
    db.exec(`
      CREATE TABLE IF NOT EXISTS notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        department TEXT NOT NULL DEFAULT 'PRESERVATION',
        category TEXT NOT NULL DEFAULT 'general',
        severity TEXT NOT NULL DEFAULT 'info' CHECK(severity IN ('info', 'success', 'warning', 'urgent')),
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        link TEXT,
        entity_type TEXT,
        entity_id INTEGER,
        entity_ref TEXT,
        actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        actor_name TEXT,
        target_roles TEXT NOT NULL DEFAULT 'SUPER_ADMIN,HOD,MANAGER,BDO_MANAGER',
        target_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        source_history_id INTEGER,
        created_at TEXT DEFAULT (datetime('now', '-5 hours'))
      );
      CREATE INDEX IF NOT EXISTS idx_notifications_dept_created ON notifications(department, created_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS idx_notifications_category ON notifications(category);
      CREATE INDEX IF NOT EXISTS idx_notifications_target_user ON notifications(target_user_id);
      CREATE INDEX IF NOT EXISTS idx_notifications_entity ON notifications(entity_type, entity_id);
      CREATE INDEX IF NOT EXISTS idx_notifications_source_hist ON notifications(source_history_id);

      CREATE TABLE IF NOT EXISTS notification_reads (
        notification_id INTEGER NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        read_at TEXT,
        dismissed INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (notification_id, user_id)
      );
      CREATE INDEX IF NOT EXISTS idx_notification_reads_user ON notification_reads(user_id, dismissed);

      CREATE TABLE IF NOT EXISTS notification_user_state (
        user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        last_read_all_id INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT DEFAULT (datetime('now', '-5 hours'))
      );

      DROP TRIGGER IF EXISTS trg_wo_history_to_notifications;
      CREATE TRIGGER trg_wo_history_to_notifications
      AFTER INSERT ON wo_history
      WHEN NOT (NEW.action LIKE 'Assigned LLC CRO Team:%' AND COALESCE(NEW.details, '') LIKE '%upon creation%')
      BEGIN
        INSERT INTO notifications (
          department, category, severity, title, message, link,
          entity_type, entity_id, entity_ref, actor_id, actor_name,
          target_roles, target_user_id, source_history_id, created_at
        )
        SELECT
          COALESCE(NULLIF(TRIM(wo.department), ''), 'PRESERVATION'),
          CASE
            WHEN LOWER(NEW.action) LIKE '%comment%' OR LOWER(NEW.action) LIKE '%job note%' THEN 'job_note'
            WHEN NEW.action LIKE 'Assigned%' OR NEW.action LIKE 'Unassigned%' THEN 'assignment'
            WHEN NEW.action LIKE 'Payment%' OR NEW.action LIKE 'Contractor Payment%' THEN 'payment'
            WHEN NEW.action LIKE 'Cancel%' OR NEW.action LIKE 'Revived%' THEN 'cancellation'
            WHEN NEW.action LIKE 'Stage Revert%' OR NEW.action LIKE 'Stage Reverted%' THEN 'revert'
            WHEN NEW.action LIKE '%RTV%' OR NEW.action LIKE '%Issue%' OR NEW.action LIKE '%escalated%' OR NEW.action LIKE '%Unresponsive%' THEN 'issue'
            WHEN NEW.action LIKE '%Financial%' OR NEW.action LIKE '%Approval Amount%' OR NEW.action LIKE '%Phone Sell%' OR NEW.action LIKE '%ECD%' OR NEW.action LIKE '%Pay Date%' THEN 'financial'
            WHEN LOWER(NEW.action) LIKE '%created%' OR NEW.action LIKE 'Child Work Order%' THEN 'work_order'
            WHEN NEW.action LIKE 'Marked as RFO%' OR NEW.action LIKE 'Remarked as RFO%' OR NEW.action LIKE 'Status changed%'
              OR NEW.action LIKE 'Started work%' OR NEW.action LIKE 'Submitted%' OR NEW.action LIKE 'Moved %'
              OR NEW.action LIKE 'Scheduled %' OR NEW.action LIKE 'Vendor Arrived%' OR NEW.action LIKE 'QC Completed%'
              OR NEW.action LIKE 'Work Submitted%' OR NEW.action LIKE 'Marked for follow up%'
              OR (NEW.old_status IS NOT NULL AND NEW.new_status IS NOT NULL AND NEW.old_status != NEW.new_status) THEN 'status'
            ELSE 'work_order'
          END,
          CASE
            WHEN NEW.action LIKE '%escalated%' OR NEW.action LIKE '%Issue%' OR NEW.new_status IN ('Issue', 'TETP') OR LOWER(NEW.action) LIKE '%cancellation requested%' THEN 'urgent'
            WHEN NEW.action LIKE '%RTV%' OR NEW.action LIKE 'Cancel%' OR NEW.action LIKE '%Unresponsive%' OR NEW.action LIKE 'Returned to vendor%' OR NEW.action LIKE 'Stage Revert%' OR NEW.new_status = 'RTV' THEN 'warning'
            WHEN NEW.action LIKE 'Submitted%' OR NEW.action LIKE 'Work Submitted%' OR NEW.action LIKE 'QC Completed%' OR NEW.action LIKE '%Approved%' OR NEW.action LIKE 'Marked as RFO%' OR NEW.action LIKE 'Revived%' OR NEW.new_status IN ('Submitted', 'Closed', 'Paid & Closed', 'RFO') THEN 'success'
            ELSE 'info'
          END,
          'WO #' || wo.wo_number || ' — ' || NEW.action,
          COALESCE(
            NULLIF(TRIM(NEW.details), ''),
            CASE
              WHEN NEW.old_status IS NOT NULL AND NEW.new_status IS NOT NULL AND NEW.old_status != NEW.new_status
                THEN NEW.old_status || ' → ' || NEW.new_status
              ELSE NEW.action
            END
          ) || CASE WHEN l.name IS NOT NULL AND TRIM(l.name) != '' THEN ' [' || l.name || ']' ELSE '' END,
          '/work-orders/' || wo.id,
          'work_order',
          wo.id,
          wo.wo_number,
          NEW.user_id,
          COALESCE(u.name, 'System'),
          CASE
            WHEN NEW.action LIKE 'Payment%' OR NEW.action LIKE 'Contractor Payment%' THEN 'SUPER_ADMIN,HOD,MANAGER,BDO_MANAGER,ACCOUNTS'
            ELSE 'SUPER_ADMIN,HOD,MANAGER,BDO_MANAGER'
          END,
          CASE
            WHEN NEW.action LIKE 'Assigned BDO:%' THEN wo.assigned_bdo_id
            WHEN NEW.action LIKE 'Assigned CRO:%' THEN wo.assigned_cro_id
            ELSE NULL
          END,
          NEW.id,
          datetime('now', '-5 hours')
        FROM work_orders wo
        LEFT JOIN llcs l ON l.id = wo.llc_id
        LEFT JOIN users u ON u.id = NEW.user_id
        WHERE wo.id = NEW.wo_id;
      END;
    `);

    const existingNotifCount = db.prepare('SELECT COUNT(*) as cnt FROM notifications').get() as { cnt: number };
    if (existingNotifCount.cnt === 0) {
      db.prepare(`
        INSERT INTO notifications (
          department, category, severity, title, message, link,
          entity_type, entity_id, entity_ref, actor_id, actor_name,
          target_roles, target_user_id, source_history_id, created_at
        )
        SELECT
          department, category, severity, title, message, link,
          entity_type, entity_id, entity_ref, actor_id, actor_name,
          target_roles, target_user_id, source_history_id, created_at
        FROM (
          SELECT
            h.id as h_id,
            COALESCE(NULLIF(TRIM(wo.department), ''), 'PRESERVATION') as department,
            CASE
              WHEN LOWER(h.action) LIKE '%comment%' OR LOWER(h.action) LIKE '%job note%' THEN 'job_note'
              WHEN h.action LIKE 'Assigned%' OR h.action LIKE 'Unassigned%' THEN 'assignment'
              WHEN h.action LIKE 'Payment%' OR h.action LIKE 'Contractor Payment%' THEN 'payment'
              WHEN h.action LIKE 'Cancel%' OR h.action LIKE 'Revived%' THEN 'cancellation'
              WHEN h.action LIKE 'Stage Revert%' OR h.action LIKE 'Stage Reverted%' THEN 'revert'
              WHEN h.action LIKE '%RTV%' OR h.action LIKE '%Issue%' OR h.action LIKE '%escalated%' OR h.action LIKE '%Unresponsive%' THEN 'issue'
              WHEN h.action LIKE '%Financial%' OR h.action LIKE '%Approval Amount%' OR h.action LIKE '%Phone Sell%' OR h.action LIKE '%ECD%' OR h.action LIKE '%Pay Date%' THEN 'financial'
              WHEN LOWER(h.action) LIKE '%created%' OR h.action LIKE 'Child Work Order%' THEN 'work_order'
              WHEN h.action LIKE 'Marked as RFO%' OR h.action LIKE 'Remarked as RFO%' OR h.action LIKE 'Status changed%'
                OR h.action LIKE 'Started work%' OR h.action LIKE 'Submitted%' OR h.action LIKE 'Moved %'
                OR h.action LIKE 'Scheduled %' OR h.action LIKE 'Vendor Arrived%' OR h.action LIKE 'QC Completed%'
                OR h.action LIKE 'Work Submitted%' OR h.action LIKE 'Marked for follow up%'
                OR (h.old_status IS NOT NULL AND h.new_status IS NOT NULL AND h.old_status != h.new_status) THEN 'status'
              ELSE 'work_order'
            END as category,
            CASE
              WHEN h.action LIKE '%escalated%' OR h.action LIKE '%Issue%' OR h.new_status IN ('Issue', 'TETP') OR LOWER(h.action) LIKE '%cancellation requested%' THEN 'urgent'
              WHEN h.action LIKE '%RTV%' OR h.action LIKE 'Cancel%' OR h.action LIKE '%Unresponsive%' OR h.action LIKE 'Returned to vendor%' OR h.action LIKE 'Stage Revert%' OR h.new_status = 'RTV' THEN 'warning'
              WHEN h.action LIKE 'Submitted%' OR h.action LIKE 'Work Submitted%' OR h.action LIKE 'QC Completed%' OR h.action LIKE '%Approved%' OR h.action LIKE 'Marked as RFO%' OR h.action LIKE 'Revived%' OR h.new_status IN ('Submitted', 'Closed', 'Paid & Closed', 'RFO') THEN 'success'
              ELSE 'info'
            END as severity,
            'WO #' || wo.wo_number || ' — ' || h.action as title,
            COALESCE(
              NULLIF(TRIM(h.details), ''),
              CASE
                WHEN h.old_status IS NOT NULL AND h.new_status IS NOT NULL AND h.old_status != h.new_status
                  THEN h.old_status || ' → ' || h.new_status
                ELSE h.action
              END
            ) || CASE WHEN l.name IS NOT NULL AND TRIM(l.name) != '' THEN ' [' || l.name || ']' ELSE '' END as message,
            '/work-orders/' || wo.id as link,
            'work_order' as entity_type,
            wo.id as entity_id,
            wo.wo_number as entity_ref,
            h.user_id as actor_id,
            COALESCE(u.name, 'System') as actor_name,
            CASE
              WHEN h.action LIKE 'Payment%' OR h.action LIKE 'Contractor Payment%' THEN 'SUPER_ADMIN,HOD,MANAGER,BDO_MANAGER,ACCOUNTS'
              ELSE 'SUPER_ADMIN,HOD,MANAGER,BDO_MANAGER'
            END as target_roles,
            CASE
              WHEN h.action LIKE 'Assigned BDO:%' THEN wo.assigned_bdo_id
              WHEN h.action LIKE 'Assigned CRO:%' THEN wo.assigned_cro_id
              ELSE NULL
            END as target_user_id,
            h.id as source_history_id,
            COALESCE(h.created_at, datetime('now', '-5 hours')) as created_at
          FROM wo_history h
          JOIN work_orders wo ON wo.id = h.wo_id
          LEFT JOIN llcs l ON l.id = wo.llc_id
          LEFT JOIN users u ON u.id = h.user_id
          WHERE NOT (h.action LIKE 'Assigned LLC CRO Team:%' AND COALESCE(h.details, '') LIKE '%upon creation%')
          ORDER BY h.id DESC
          LIMIT 25
        )
        ORDER BY h_id ASC
      `).run();
    }

    // Seed default settings for PPW automation and Ollama AI
    db.prepare("INSERT OR IGNORE INTO system_settings (key, value) VALUES ('ppw_automation_webhook_url', '')").run();
    db.prepare("INSERT OR IGNORE INTO system_settings (key, value) VALUES ('ppw_automation_api_key', '')").run();
    db.prepare("INSERT OR IGNORE INTO system_settings (key, value) VALUES ('ollama_base_url', 'http://localhost:11434')").run();
    db.prepare("INSERT OR IGNORE INTO system_settings (key, value) VALUES ('ollama_model', 'qwen2.5-coder:7b')").run();
  } catch (e) {
    console.error('Migration error checking columns:', e);
  }

  // Seed default admin and manager if no users exist
  const userCount = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
  if (userCount.count === 0) {
    const adminPwd = hashSync('admin123', 10);
    const managerPwd = hashSync('manager123', 10);

    db.prepare(`
      INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)
    `).run('Admin HOD', 'admin@winops.com', adminPwd, 'HOD');

    db.prepare(`
      INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)
    `).run('Sarah Manager', 'manager@winops.com', managerPwd, 'BDO_MANAGER');
  }

  // Ensure default Accounts & Compliance user exists
  const accountsUser = db.prepare('SELECT id FROM users WHERE email IN (?, ?)').get('accounts@winops.com', 'accounts@winbdo.com');
  if (!accountsUser) {
    const accountsPwd = hashSync('accounts123', 10);
    db.prepare(`
      INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)
    `).run('Accounts & Compliance Team', 'accounts@winops.com', accountsPwd, 'ACCOUNTS');
  }

  // Ensure default sample CRO user exists
  const croUser = db.prepare('SELECT id FROM users WHERE email IN (?, ?)').get('cro@winops.com', 'cro@winbdo.com');
  if (!croUser) {
    const croPwd = hashSync('cro123', 10);
    db.prepare(`
      INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)
    `).run('David CRO', 'cro@winops.com', croPwd, 'CRO');
  }

  // Ensure Super Admin users exist
  const superAdminPwd = hashSync('1234', 10);
  const superAdmins = [
    { name: 'Hasib', email: 'hasib@winbridgebd.com' },
    { name: 'Anik Siddiki', email: 'anik@winbridgebd.com' }
  ];
  for (const sa of superAdmins) {
    const existing = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(sa.email.toLowerCase()) as { id: number } | undefined;
    if (!existing) {
      db.prepare(`
        INSERT INTO users (name, email, password, role, department, active) VALUES (?, ?, ?, 'SUPER_ADMIN', 'ALL', 1)
      `).run(sa.name, sa.email, superAdminPwd);
    } else {
      db.prepare("UPDATE users SET role = 'SUPER_ADMIN', department = 'ALL' WHERE id = ?").run(existing.id);
    }
  }

  // Set all existing users EXCEPT Super Admin to Preservation department
  db.prepare("UPDATE users SET department = 'PRESERVATION' WHERE role != 'SUPER_ADMIN' AND (department IS NULL OR department = 'ALL')").run();

  // Ensure the 3 HOD accounts exist and are assigned to their respective departments
  const hodAccounts = [
    {
      name: 'Simon Boliver',
      email: 'simon@winbridgebd.com',
      role: 'HOD',
      department: 'PRESERVATION',
    },
    {
      name: 'Rafael Rodrigueze',
      email: 'rafael@winbridgebd.com',
      role: 'HOD',
      department: 'RESIDENTIAL_DEVELOPMENT',
    },
    {
      name: 'Don Smith',
      email: 'don@winbridgebd.com',
      role: 'HOD',
      department: 'COMMERCIAL',
    },
  ];

  const defaultHodPwd = hashSync('admin123', 10);
  for (const h of hodAccounts) {
    const existing = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(h.email.toLowerCase()) as { id: number } | undefined;
    if (existing) {
      db.prepare('UPDATE users SET name = ?, role = ?, department = ?, active = 1 WHERE id = ?')
        .run(h.name, h.role, h.department, existing.id);
    } else {
      db.prepare('INSERT INTO users (name, email, password, role, department, active) VALUES (?, ?, ?, ?, ?, 1)')
        .run(h.name, h.email, defaultHodPwd, h.role, h.department);
    }
  }

  // Update any existing @winbdo.com emails to @winops.com
  db.prepare("UPDATE users SET email = REPLACE(email, '@winbdo.com', '@winops.com') WHERE email LIKE '%@winbdo.com'").run();

  // Demote previous placeholder Admin HOD to Manager so Simon Boliver is the sole Preservation HOD
  db.prepare("UPDATE users SET role = 'MANAGER' WHERE email IN ('admin@winops.com', 'admin@winbdo.com') AND role = 'HOD'").run();

  // Link initial sample CROs to LLCs if assignments table is empty
  const assignCount = db.prepare('SELECT COUNT(*) as count FROM llc_cro_assignments').get() as { count: number };
  if (assignCount.count === 0) {
    const dCro = db.prepare('SELECT id FROM users WHERE email IN (?, ?)').get('cro@winops.com', 'cro@winbdo.com') as { id: number } | undefined;
    const allLlcs = db.prepare('SELECT id FROM llcs').all() as { id: number }[];
    if (dCro && allLlcs.length > 0) {
      const insAssignment = db.prepare('INSERT OR IGNORE INTO llc_cro_assignments (llc_id, cro_id) VALUES (?, ?)');
      for (const llc of allLlcs.slice(0, 3)) {
        insAssignment.run(llc.id, dCro.id);
      }
    }
  }

  // Ensure sample CRO user exists for Residential Development
  const rdCro = db.prepare('SELECT id FROM users WHERE email = ?').get('carlos@winbridgebd.com');
  if (!rdCro) {
    const rdCroPwd = hashSync('1234', 10);
    db.prepare(`
      INSERT INTO users (name, email, password, role, department, active) VALUES (?, ?, ?, 'CRO', 'RESIDENTIAL_DEVELOPMENT', 1)
    `).run('Carlos Mendez', 'carlos@winbridgebd.com', rdCroPwd);
  }

  // Ensure sample IT Officers exist for IT & Systems
  const sampleOfficers = [
    { name: 'Tanvir Ahmed', email: 'tanvir@winbridgebd.com' },
    { name: 'Fahim Rahman', email: 'fahim@winbridgebd.com' },
    { name: 'Devon Lane', email: 'devon@winbridgebd.com' },
  ];
  for (const off of sampleOfficers) {
    const existing = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(off.email.toLowerCase()) as { id: number } | undefined;
    if (!existing) {
      const offPwd = hashSync('1234', 10);
      db.prepare(`
        INSERT INTO users (name, email, password, role, department, active) VALUES (?, ?, ?, 'OFFICER', 'IT_SYSTEMS', 1)
      `).run(off.name, off.email, offPwd);
    }
  }

  // Seed initial sample tasks for IT & Systems Kanban
  const taskCount = db.prepare('SELECT COUNT(*) as count FROM it_tasks').get() as { count: number };
  if (taskCount.count === 0) {
    const adminUser = db.prepare("SELECT id FROM users WHERE email = 'anik@winbridgebd.com'").get() as { id: number } | undefined;
    const tanvir = db.prepare("SELECT id FROM users WHERE email = 'tanvir@winbridgebd.com'").get() as { id: number } | undefined;
    const fahim = db.prepare("SELECT id FROM users WHERE email = 'fahim@winbridgebd.com'").get() as { id: number } | undefined;
    const devon = db.prepare("SELECT id FROM users WHERE email = 'devon@winbridgebd.com'").get() as { id: number } | undefined;

    const createdById = adminUser ? adminUser.id : 1;

    const sampleTasks = [
      {
        title: 'Set up Server Monitoring & Resource Telemetry Daemon',
        description: 'Deploy daemon to monitor CPU, memory usage, and disk space for SQLite WAL database file.',
        status: 'IN_PROGRESS',
        priority: 'High',
        assigned_to_id: tanvir?.id || null,
        due_date: '2026-11-15',
        position: 0,
        tags: 'Infra, Monitoring',
      },
      {
        title: 'Configure PPW Comment Webhook Automatic Retry Queue',
        description: 'Implement exponential backoff retry for external automation server dispatches.',
        status: 'TODO',
        priority: 'Urgent',
        assigned_to_id: fahim?.id || null,
        due_date: '2026-11-12',
        position: 0,
        tags: 'PPW, Webhooks',
      },
      {
        title: 'Audit TLS Certificates & IMAP Mailbox Latency',
        description: 'Check TLS 1.3 socket negotiation times across all active LLC dispatch mailboxes.',
        status: 'REVIEW',
        priority: 'Medium',
        assigned_to_id: devon?.id || null,
        due_date: '2026-11-14',
        position: 0,
        tags: 'Security, Gmail',
      },
      {
        title: 'Standardize SQLite WAL Automated Nightly Backup Script',
        description: 'Nightly SQLite VACUUM INTO backup script to archive winbdo.db without service downtime.',
        status: 'DONE',
        priority: 'High',
        assigned_to_id: tanvir?.id || null,
        due_date: '2026-11-08',
        position: 0,
        tags: 'Database, Backup',
      },
      {
        title: 'Validate Quo VOIP API Webhook Secret Signatures',
        description: 'Verify HMAC SHA-256 signatures for incoming call and SMS event webhooks.',
        status: 'TODO',
        priority: 'Low',
        assigned_to_id: fahim?.id || null,
        due_date: '2026-11-20',
        position: 1,
        tags: 'VOIP, Quo',
      },
    ];

    const insertTask = db.prepare(`
      INSERT INTO it_tasks (title, description, status, priority, assigned_to_id, created_by_id, due_date, position, tags, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', '-5 hours'), datetime('now', '-5 hours'))
    `);

    for (const t of sampleTasks) {
      insertTask.run(t.title, t.description, t.status, t.priority, t.assigned_to_id, createdById, t.due_date, t.position, t.tags);
    }
  }



  // === QUO (OPENPHONE) & GMAIL TABLES ===
  db.exec(`
    CREATE TABLE IF NOT EXISTS quo_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      llc_id INTEGER UNIQUE NOT NULL,
      api_key TEXT,
      webhook_secret TEXT,
      account_name TEXT,
      active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (llc_id) REFERENCES llcs(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS quo_phone_numbers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      llc_id INTEGER NOT NULL,
      phone_number TEXT NOT NULL,
      openphone_id TEXT,
      label TEXT DEFAULT 'Main Line',
      active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (llc_id) REFERENCES llcs(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS quo_daily_stats (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      phone_number_id INTEGER NOT NULL,
      llc_id INTEGER NOT NULL,
      total_calls INTEGER DEFAULT 0,
      messages_sent INTEGER DEFAULT 0,
      calls_missed INTEGER DEFAULT 0,
      call_duration_seconds INTEGER DEFAULT 0,
      last_synced_at TEXT DEFAULT (datetime('now')),
      UNIQUE(date, phone_number_id),
      FOREIGN KEY (phone_number_id) REFERENCES quo_phone_numbers(id) ON DELETE CASCADE,
      FOREIGN KEY (llc_id) REFERENCES llcs(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS gmail_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      llc_id INTEGER NOT NULL,
      email_address TEXT NOT NULL,
      label TEXT DEFAULT 'Dispatch Inbox',
      access_token TEXT,
      refresh_token TEXT,
      token_expiry TEXT,
      active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (llc_id) REFERENCES llcs(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS gmail_daily_stats (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      account_id INTEGER NOT NULL,
      llc_id INTEGER NOT NULL,
      received_count INTEGER DEFAULT 0,
      sent_count INTEGER DEFAULT 0,
      replied_count INTEGER DEFAULT 0,
      drafted_count INTEGER DEFAULT 0,
      unread_count INTEGER DEFAULT 0,
      last_synced_at TEXT DEFAULT (datetime('now')),
      UNIQUE(date, account_id),
      FOREIGN KEY (account_id) REFERENCES gmail_accounts(id) ON DELETE CASCADE,
      FOREIGN KEY (llc_id) REFERENCES llcs(id) ON DELETE CASCADE
    );
  `);

  // Default communication settings
  db.prepare(`
    INSERT OR IGNORE INTO system_settings (key, value)
    VALUES ('gmail_excluded_keywords', 'ppw, auth code, verification code, otp, security code, login code')
  `).run();

  // Quo Accounts and Gmail Accounts are created manually by HOD in Admin > Communications

  // Ensure every LLC has a Quo Account entry
  db.exec(`
    INSERT OR IGNORE INTO quo_accounts (llc_id, account_name)
    SELECT id, name || ' Quo Workspace' FROM llcs;
  `);

  try {
    db.exec(`ALTER TABLE gmail_accounts ADD COLUMN app_password TEXT;`);
  } catch {}

  // Ensure Residential Development LLCs have distinct Quo phone numbers & Gmail accounts configured
  try {
    const rdLlcs = db.prepare("SELECT id, name FROM llcs WHERE department = 'RESIDENTIAL_DEVELOPMENT'").all() as { id: number; name: string }[];
    const rdPhoneCount = db.prepare(`
      SELECT COUNT(*) as count 
      FROM quo_phone_numbers qp 
      JOIN llcs l ON qp.llc_id = l.id 
      WHERE l.department = 'RESIDENTIAL_DEVELOPMENT'
    `).get() as { count: number };

    if (rdPhoneCount.count === 0 && rdLlcs.length > 0) {
      const rdSeeds = [
        { name: 'Americare Property Solutions', phones: [{ num: '(470) 512-8821', label: 'RD Dispatch & Permits' }, { num: '(470) 789-4412', label: 'Resident & Contractor Line' }], email: 'residential@americarepropsolutions.com', label: 'Americare RD Inbox' },
        { name: 'Credence Contracting Services Co', phones: [{ num: '(865) 409-7714', label: 'RD Operations Line' }, { num: '(865) 622-3150', label: 'Subcontractor & Vendor Line' }], email: 'residential@credencecontracting.com', label: 'Credence RD Inbox' },
        { name: 'Ezze Field Services Inc.', phones: [{ num: '(203) 889-4410', label: 'RD Field Coordinator' }, { num: '(203) 914-7225', label: 'Resident Communication' }], email: 'dispatch.rd@ezzefieldservices.com', label: 'Ezze RD Inbox' },
        { name: 'Goldbrick Contracting Services', phones: [{ num: '(216) 402-9911', label: 'Residential Project Line' }], email: 'projects@goldbrickcontracting.com', label: 'Goldbrick RD Inbox' },
        { name: 'Rentafix Property Maintenance & Management LLC', phones: [{ num: '(860) 819-3320', label: 'RD Renovation Line' }, { num: '(860) 904-6115', label: 'Resident Access & Scheduling' }], email: 'residential@rentafixpropmanagement.com', label: 'Rentafix RD Inbox' },
        { name: 'Prime Home Restoration', phones: [{ num: '(571) 480-2219', label: 'RD Buildouts & QC' }], email: 'rd@primehomerestoration.com', label: 'Prime Home RD Inbox' },
        { name: 'TRI STATES CONSTRUCTION LLC', phones: [{ num: '(313) 752-8840', label: 'RD Construction Line' }], email: 'dispatch@tristatesconstruction.com', label: 'Tri States RD Inbox' },
        { name: 'Kona Property Preservation', phones: [{ num: '(808) 465-1190', label: 'RD Site Operations' }], email: 'operations@konaproperty.com', label: 'Kona RD Inbox' },
      ];

      const insPhone = db.prepare("INSERT INTO quo_phone_numbers (llc_id, phone_number, label, active) VALUES (?, ?, ?, 1)");
      const insGmail = db.prepare("INSERT INTO gmail_accounts (llc_id, email_address, label, active) VALUES (?, ?, ?, 1)");

      for (const seed of rdSeeds) {
        const llc = rdLlcs.find(l => l.name === seed.name);
        if (llc) {
          for (const p of seed.phones) {
            insPhone.run(llc.id, p.num, p.label);
          }
          if (seed.email) {
            insGmail.run(llc.id, seed.email, seed.label);
          }
        }
      }
    }
  } catch (seedErr) {
    console.warn('Residential communication seed error:', seedErr);
  }

  // Enforce USA Time (UTC - 5) on all audit logs, comments, cancellation requests, and submitted_at backfill
  try {
    // 1. One-time idempotent migration shifting historical UTC timestamps to USA Time (UTC - 5)
    const logMigrated = db.prepare("SELECT value FROM system_settings WHERE key = 'tz_utc_minus_5_logs_migrated_v1'").get() as { value: string } | undefined;
    if (!logMigrated || logMigrated.value !== '1') {
      const migrateTz = db.transaction(() => {
        db.prepare(`
          UPDATE wo_history
          SET created_at = datetime(created_at, '-5 hours')
          WHERE created_at IS NOT NULL AND created_at NOT LIKE '%Z' AND created_at NOT LIKE '%-05:00'
        `).run();
        db.prepare(`
          UPDATE wo_comments
          SET created_at = datetime(created_at, '-5 hours')
          WHERE created_at IS NOT NULL AND created_at NOT LIKE '%Z' AND created_at NOT LIKE '%-05:00'
        `).run();
        db.prepare(`
          UPDATE wo_cancellation_requests
          SET created_at = datetime(created_at, '-5 hours')
          WHERE created_at IS NOT NULL AND created_at NOT LIKE '%Z' AND created_at NOT LIKE '%-05:00'
        `).run();
        db.prepare(`
          UPDATE work_orders
          SET rtv_at = datetime(rtv_at, '-5 hours')
          WHERE rtv_at IS NOT NULL AND rtv_at NOT LIKE '%Z' AND rtv_at NOT LIKE '%-05:00'
        `).run();
        db.prepare(`
          UPDATE work_orders
          SET issue_raised_at = datetime(issue_raised_at, '-5 hours')
          WHERE issue_raised_at IS NOT NULL AND issue_raised_at NOT LIKE '%Z' AND issue_raised_at NOT LIKE '%-05:00'
        `).run();
        db.prepare(`
          UPDATE work_orders
          SET issue_resolved_at = datetime(issue_resolved_at, '-5 hours')
          WHERE issue_resolved_at IS NOT NULL AND issue_resolved_at NOT LIKE '%Z' AND issue_resolved_at NOT LIKE '%-05:00'
        `).run();
        db.prepare(`
          INSERT INTO system_settings (key, value, updated_at)
          VALUES ('tz_utc_minus_5_logs_migrated_v1', '1', datetime('now', '-5 hours'))
          ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = datetime('now', '-5 hours')
        `).run();
      });
      migrateTz();
    }

    // 2. One-time idempotent backfill of submitted_at (in USA Time UTC - 5) for Preservation Submitted/Re-Submitted WOs
    const subBackfilled = db.prepare("SELECT value FROM system_settings WHERE key = 'wo_submitted_at_est_backfilled_v1'").get() as { value: string } | undefined;
    if (!subBackfilled || subBackfilled.value !== '1') {
      const backfillSub = db.transaction(() => {
        db.prepare(`
          UPDATE work_orders
          SET submitted_at = COALESCE(
            (
              SELECT h.created_at
              FROM wo_history h
              WHERE h.wo_id = work_orders.id
                AND h.new_status IN ('Submitted', 'Re-submitted', 'Re-Submitted')
              ORDER BY h.id DESC
              LIMIT 1
            ),
            CASE
              WHEN updated_at IS NOT NULL THEN updated_at
              ELSE created_at
            END
          )
          WHERE status IN ('Submitted', 'Re-submitted', 'Re-Submitted')
            AND (department = 'PRESERVATION' OR department IS NULL)
            AND (submitted_at IS NULL OR TRIM(submitted_at) = '')
        `).run();
        db.prepare(`
          INSERT INTO system_settings (key, value, updated_at)
          VALUES ('wo_submitted_at_est_backfilled_v1', '1', datetime('now', '-5 hours'))
          ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = datetime('now', '-5 hours')
        `).run();
      });
      backfillSub();
    }

    // 3. Triggers so future inserts into audit logs, comments, and cancellation requests always store USA Time (UTC - 5)
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS trg_wo_history_est_created_at
      AFTER INSERT ON wo_history
      WHEN NEW.created_at IS NOT NULL
        AND NEW.created_at NOT LIKE '%Z'
        AND NEW.created_at NOT LIKE '%-05:00'
        AND NEW.created_at >= datetime('now', '-1 hour')
      BEGIN
        UPDATE wo_history SET created_at = datetime(NEW.created_at, '-5 hours') WHERE id = NEW.id;
      END;

      CREATE TRIGGER IF NOT EXISTS trg_wo_comments_est_created_at
      AFTER INSERT ON wo_comments
      WHEN NEW.created_at IS NOT NULL
        AND NEW.created_at NOT LIKE '%Z'
        AND NEW.created_at NOT LIKE '%-05:00'
        AND NEW.created_at >= datetime('now', '-1 hour')
      BEGIN
        UPDATE wo_comments SET created_at = datetime(NEW.created_at, '-5 hours') WHERE id = NEW.id;
      END;

      CREATE TRIGGER IF NOT EXISTS trg_wo_cancel_req_est_created_at
      AFTER INSERT ON wo_cancellation_requests
      WHEN NEW.created_at IS NOT NULL
        AND NEW.created_at NOT LIKE '%Z'
        AND NEW.created_at NOT LIKE '%-05:00'
        AND NEW.created_at >= datetime('now', '-1 hour')
      BEGIN
        UPDATE wo_cancellation_requests SET created_at = datetime(NEW.created_at, '-5 hours') WHERE id = NEW.id;
      END;
    `);
  } catch (tzErr) {
    console.error('Timezone log migration/trigger error:', tzErr);
  }

  // Preservation LLC/Client active flag + Spam / Failed Imports Quarantine Queue
  try {
    const llcCols = db.prepare('PRAGMA table_info(llcs)').all() as { name: string }[];
    if (!llcCols.some(col => col.name === 'active')) {
      db.prepare('ALTER TABLE llcs ADD COLUMN active INTEGER NOT NULL DEFAULT 1').run();
    }

    const clientCols = db.prepare('PRAGMA table_info(clients)').all() as { name: string }[];
    if (!clientCols.some(col => col.name === 'active')) {
      db.prepare('ALTER TABLE clients ADD COLUMN active INTEGER NOT NULL DEFAULT 1').run();
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS wo_spam_queue (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        department TEXT NOT NULL DEFAULT 'PRESERVATION',
        source TEXT NOT NULL DEFAULT 'MS_TEAMS',
        sender TEXT,
        sender_email TEXT,
        raw_message TEXT NOT NULL,
        raw_payload TEXT,
        failure_reason TEXT NOT NULL,
        parsed_wo_number TEXT,
        parsed_address TEXT,
        parsed_client_name TEXT,
        parsed_llc_name TEXT,
        parsed_work_type TEXT DEFAULT 'Bid Request',
        parsed_invoice_amount REAL,
        parsed_ppw TEXT,
        parsed_ppw_date TEXT,
        parsed_due_date TEXT,
        parsed_priority TEXT DEFAULT 'Medium',
        teams_message_id INTEGER,
        chat_id TEXT,
        status TEXT NOT NULL DEFAULT 'SPAM' CHECK(status IN ('SPAM', 'IMPORTED', 'DISMISSED')),
        imported_wo_id INTEGER REFERENCES work_orders(id) ON DELETE SET NULL,
        reviewed_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        reviewed_at TEXT,
        created_at TEXT DEFAULT (datetime('now', '-5 hours')),
        updated_at TEXT DEFAULT (datetime('now', '-5 hours'))
      );
      CREATE INDEX IF NOT EXISTS idx_wo_spam_dept_status ON wo_spam_queue(department, status);
      CREATE INDEX IF NOT EXISTS idx_wo_spam_wo_num ON wo_spam_queue(parsed_wo_number);
    `);

    const spamBackfilled = db.prepare("SELECT value FROM system_settings WHERE key = 'wo_spam_backfilled_v1'").get() as { value: string } | undefined;
    if (!spamBackfilled || spamBackfilled.value !== '1') {
      const runBackfill = db.transaction(() => {
        const candidates = db.prepare(`
          SELECT tm.id, tm.sender, tm.raw_message, tm.parsed_wo_number, tm.action_taken, tm.created_at
          FROM teams_messages tm
          WHERE (tm.department = 'PRESERVATION' OR tm.department IS NULL)
            AND tm.sender NOT IN ('WinGrow Bot', 'WinOps Bot', 'WinBDO Bot')
            AND (
              tm.action_taken = 'rejected'
              OR (
                tm.action_taken = 'ignored'
                AND (tm.raw_message LIKE '%WO Number%' OR tm.raw_message LIKE '%WO#%' OR (tm.raw_message LIKE '%Address:%' AND tm.raw_message LIKE '%Client:%'))
              )
            )
            AND (tm.parsed_wo_number IS NULL OR tm.parsed_wo_number NOT IN (SELECT wo_number FROM work_orders))
          ORDER BY tm.id ASC
        `).all() as Array<{
          id: number;
          sender: string;
          raw_message: string;
          parsed_wo_number: string | null;
          action_taken: string;
          created_at: string;
        }>;

        for (const row of candidates) {
          if (!looksLikeWorkOrderMessage(row.raw_message)) continue;
          const extracted = extractBestEffortWoFields(row.raw_message);
          const woNum = extracted.parsed_wo_number || row.parsed_wo_number;
          // Double check if extracted woNum (with leading # stripped) already exists in work_orders
          if (woNum) {
            const existsWo = db.prepare('SELECT 1 FROM work_orders WHERE LOWER(TRIM(wo_number)) = LOWER(TRIM(?))').get(woNum);
            if (existsWo) continue;
          }

          const failureReason =
            row.action_taken === 'ignored'
              ? 'Invalid or unparsed WO Number format during MS Teams import'
              : 'Rejected during MS Teams import (unmatched or missing Client / LLC)';

          enqueueWorkOrderSpam(db, {
            department: 'PRESERVATION',
            source: 'MS_TEAMS',
            sender: row.sender,
            raw_message: extracted.cleanText || row.raw_message,
            failure_reason: failureReason,
            parsed_wo_number: woNum,
            parsed_address: extracted.parsed_address,
            parsed_client_name: extracted.parsed_client_name,
            parsed_llc_name: extracted.parsed_llc_name,
            parsed_work_type: extracted.parsed_work_type,
            parsed_invoice_amount: extracted.parsed_invoice_amount,
            parsed_ppw: extracted.parsed_ppw,
            parsed_ppw_date: extracted.parsed_ppw_date,
            parsed_due_date: extracted.parsed_due_date,
            parsed_priority: extracted.parsed_priority,
            teams_message_id: row.id,
            created_at: row.created_at,
          });
        }

        db.prepare(`
          INSERT INTO system_settings (key, value, updated_at)
          VALUES ('wo_spam_backfilled_v1', '1', datetime('now', '-5 hours'))
          ON CONFLICT(key) DO UPDATE SET value = '1', updated_at = datetime('now', '-5 hours')
        `).run();
      });
      runBackfill();
    }
  } catch (spamErr) {
    console.error('Preservation LLC/Client active + Spam queue migration error:', spamErr);
  }
}

export type Department = {
  id: number;
  code: string;
  name: string;
  short_name: string;
  description: string | null;
  icon: string;
  color: string;
  active: number;
  created_at: string;
  user_count?: number;
  wo_count?: number;
  hod_name?: string;
  hod_email?: string;
};

export type User = {
  id: number;
  name: string;
  email: string;
  password: string;
  role: 'SUPER_ADMIN' | 'HOD' | 'MANAGER' | 'BDO_MANAGER' | 'BDO' | 'CRO' | 'ACCOUNTS' | 'OFFICER';
  department?: string;
  active: number;
  created_at: string;
};

export type ItTaskStatus = 'TODO' | 'IN_PROGRESS' | 'REVIEW' | 'DONE';
export type ItTaskPriority = 'Low' | 'Medium' | 'High' | 'Urgent';

export type ItTask = {
  id: number;
  title: string;
  description: string | null;
  status: ItTaskStatus;
  priority: ItTaskPriority;
  assigned_to_id: number | null;
  assigned_to_name?: string | null;
  assigned_to_email?: string | null;
  created_by_id: number;
  created_by_name?: string | null;
  due_date: string | null;
  position: number;
  tags: string | null;
  department: string;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  comment_count?: number;
};

export type PlanningTask = ItTask;
export type PlanningTaskStatus = ItTaskStatus;
export type PlanningTaskPriority = ItTaskPriority;

export type ItTaskComment = {
  id: number;
  task_id: number;
  user_id: number;
  user_name?: string;
  user_email?: string;
  comment: string;
  created_at: string;
};

export type PlanningTaskComment = ItTaskComment;

export type Client = {
  id: number;
  name: string;
  department?: string;
  active?: number;
  created_at: string;
  wo_count?: number;
};

export type LLC = {
  id: number;
  name: string;
  department?: string;
  active?: number;
  created_at: string;
  wo_count?: number;
  team_id?: number | null;
  team_name?: string | null;
  cros?: { id: number; name: string; email: string }[];
  owner_name?: string | null;
  owner_email?: string | null;
  llc_email?: string | null;
  discount_rate?: number | null;
  client_discounts?: { client_id: number; client_name: string; discount_rate: number }[];
  ppw_automation_enabled?: number;
  ppw_webhook_url?: string | null;
  ppw_api_key?: string | null;
};

export type LlcClientDiscount = {
  id?: number;
  llc_id: number;
  client_id: number;
  client_name?: string;
  discount_rate: number;
  created_at?: string;
  updated_at?: string;
};

export type CroTeam = {
  id: number;
  name: string;
  department?: string;
  description: string | null;
  created_at: string;
  updated_at: string;
  members?: { id: number; name: string; email: string }[];
  llcs?: { id: number; name: string }[];
  clients?: { id: number; name: string }[];
  member_count?: number;
  llc_count?: number;
  client_count?: number;
  wo_count?: number;
};

export type LlcCroAssignment = {
  id: number;
  llc_id: number;
  cro_id: number;
  created_at: string;
  cro_name?: string;
  cro_email?: string;
  llc_name?: string;
};

export type RdContractor = {
  id: number;
  name: string;
  trade: string;
  llc_id?: number | null;
  llc_name?: string | null;
  lead_contact?: string | null;
  phone?: string | null;
  email?: string | null;
  active_sites?: number;
  rating?: number;
  insurance_status?: string;
  notes?: string | null;
  department?: string;
  payment_method?: string | null;
  payment_details?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type WoContractor = {
  id: number;
  wo_id: number;
  contractor_id?: number | null;
  preservation_contractor_id?: number | null;
  name: string;
  trade?: string | null;
  phone?: string | null;
  email?: string | null;
  assigned_at?: string;
  notes?: string | null;
  payment_method?: string | null;
  payment_details?: string | null;
};

export type WoVisitSchedule = {
  id: number;
  wo_id: number;
  contractor_id?: number | null;
  contractor_name?: string | null;
  scheduled_date: string;
  scheduled_time?: string | null;
  reschedule_reason?: string | null;
  rescheduled_by_id?: number | null;
  rescheduled_by_name?: string | null;
  status: 'Scheduled' | 'Completed' | 'Rescheduled' | 'Cancelled';
  created_at: string;
};

export type WoPhoneSell = {
  id: number;
  wo_id: number;
  cro_id: number;
  cro_name?: string | null;
  transaction_type: 'buy' | 'sell';
  item_name: string;
  description?: string | null;
  amount: number;
  receipt_number?: string | null;
  receipt_url?: string | null;
  receipt_filename?: string | null;
  receipt_notes?: string | null;
  buyer_seller_name?: string | null;
  buyer_seller_contact?: string | null;
  stage_at_sale?: string | null;
  created_at: string;
  updated_at: string;
  // Aliases for frontend compatibility
  item_description?: string | null;
  receipt_reference?: string | null;
  item_type?: string;
  notes?: string | null;
};

export type PaymentRequest = {
  id: number;
  wo_id: number;
  wo_number?: string;
  wo_address?: string;
  client_name?: string;
  llc_name?: string;
  llc_owner_name?: string;
  llc_owner_email?: string;
  llc_email?: string;
  department?: string;
  requested_by_id: number;
  requested_by_name?: string;
  requested_by_role?: string;
  category: 'Advance payment' | 'Partial payment' | 'Final Payment';
  amount: number;
  payee_type: 'Contractor' | 'Vendor' | 'Material/Supply' | 'Other';
  payee_name: string;
  payment_method?: string | null;
  payment_details?: string | null;
  notes?: string | null;
  status: 'QUEUED' | 'PROCESSED' | 'APPROVED' | 'REJECTED' | 'PAID';
  batch_id?: string | null;
  processed_by_id?: number | null;
  processed_by_name?: string | null;
  processed_at?: string | null;
  accounting_notes?: string | null;
  email_sent: number;
  email_sent_at?: string | null;
  email_recipient?: string | null;
  created_at: string;
  updated_at: string;
};

export type EmailLog = {
  id: number;
  batch_id?: string | null;
  wo_id?: number | null;
  sender_email: string;
  recipient_email: string;
  cc_email?: string | null;
  subject: string;
  body_text: string;
  body_html?: string | null;
  status: string;
  sent_at: string;
  error_message?: string | null;
};

export type WorkOrder = {
  id: number;
  wo_number: string;
  address: string;
  state?: string | null;
  client_id: number;
  llc_id: number | null;
  assigned_team_id?: number | null;
  department?: string;
  ppw: string | null;
  ppw_date: string | null;
  work_type: string;
  invoice_amount: number | null;
  contractor_payment?: number | null;
  client_invoice_amount?: number | null;
  expected_margin?: number | null;
  bid_count?: number | null;
  bid_amount?: number | null;
  in_field_submitted: number;
  created_date: string;
  rfo_date: string | null;
  due_date: string | null;
  priority: 'Low' | 'Medium' | 'High' | 'Urgent';
  status: string;
  assigned_bdo_id: number | null;
  assigned_cro_id: number | null;
  assigned_by_id: number | null;
  issue_type: 'Client' | 'CRO' | 'BDO' | null;
  rtv_at: string | null;
  ppw_job_note_status?: string | null;
  ppw_job_note_updated_at?: string | null;
  created_at: string;
  updated_at: string;
  // RD Pipeline fields
  rd_stage?: 'Imported' | 'Assigned' | 'Scheduled' | 'In progress' | 'RFO' | 'Closed';
  vendor_name?: string | null;
  vendor_phone?: string | null;
  vendor_got_resident_info?: number;
  resident_name?: string | null;
  resident_phone?: string | null;
  resident_status?: 'Pending' | 'Confirmed' | 'Unresponsive';
  resident_unresponsive_since?: string | null;
  resident_notes?: string | null;
  // Residential-only extended fields
  resident_info?: string | null;
  wo_item_details?: string | null;
  scheduled_date?: string | null;
  scheduled_time?: string | null;
  reschedule_count?: number;
  last_rescheduled_at?: string | null;
  last_rescheduled_reason?: string | null;
  vendor_at_property?: number;
  vendor_arrived_at?: string | null;
  photos_uploaded?: number;
  photos_count?: number;
  photos_notes?: string | null;
  qc_done?: number;
  qc_done_at?: string | null;
  qc_notes?: string | null;
  work_completed_at?: string | null;
  submitted_at?: string | null;
  invoice_notes?: string | null;
  // Issue fields across any stage
  is_issue?: number;
  issue_reason?: string | null;
  issue_raised_at?: string | null;
  issue_raised_by?: number | null;
  issue_raised_by_name?: string | null;
  issue_resolved_at?: string | null;
  issue_resolved_by?: number | null;
  issue_resolved_by_name?: string | null;
  issue_resolved_comment?: string | null;
  // Onsite job fields
  is_onsite_job?: number;
  onsite_declared_at?: string | null;
  onsite_notes?: string | null;
  // Client pay date fields
  client_pay_date?: string | null;
  client_pay_date_type?: 'EXPECTED' | 'CONFIRMED' | null;
  client_pay_date_notes?: string | null;
  client_pay_date_updated_by?: number | null;
  client_pay_date_updated_at?: string | null;
  // Cancellation fields
  cancellation_status?: 'PENDING_APPROVAL' | 'CANCELLED' | null;
  cancellation_reason?: string | null;
  cancellation_requested_by?: number | null;
  cancellation_requested_at?: string | null;
  cancellation_requested_by_name?: string | null;
  cancellation_requested_by_role?: string | null;
  pending_cancellation?: WoCancellationRequest | null;
  // Preservation Due Date, ECD, Material Cost & Manual Comments
  initial_due_date?: string | null;
  ecd_date?: string | null;
  ecd_comment?: string | null;
  material_cost?: number | null;
  contractor_payment_manual_comment?: string | null;
  client_representatives?: ClientRepresentative[];
  // Joined fields & sub-lists
  client_name?: string;
  llc_name?: string;
  llc_discount_rate?: number | null;
  discounted_approval_amount?: number | null;
  llc_ppw_automation_enabled?: number;
  llc_ppw_webhook_url?: string | null;
  team_name?: string;
  bdo_name?: string;
  cro_name?: string;
  assigned_by_name?: string;
  assigned_cros?: User[];
  pending_stage_revert?: RdStageRevertRequest | null;
  stage_revert_history?: RdStageRevertRequest[];
  assigned_contractors?: WoContractor[];
  visit_schedules?: WoVisitSchedule[];
  phone_sells?: WoPhoneSell[];
  payment_requests?: PaymentRequest[];
  // Residential Child Work Order Architecture
  parent_wo_id?: number | null;
  parent_wo_number?: string | null;
  parent_wo_address?: string | null;
  child_scope?: string | null;
  child_count?: number;
  child_work_orders?: (WorkOrder & { contractor_names?: string })[];
  parent_work_order?: WorkOrder | null;
  project_financials?: {
    root_wo_id?: number;
    total_approved_amount: number;
    total_client_invoice: number;
    total_contractor_payment: number;
    total_phone_sells: number;
    total_payment_requests: number;
    net_project_margin: number;
    margin_percentage: number;
    child_count: number;
    completed_children: number;
  };
};

export interface ClientRepresentative {
  id: number;
  client_id: number;
  name: string;
  email?: string | null;
  phone?: string | null;
  role_or_title?: string | null;
  notes?: string | null;
  created_by?: number | null;
  created_at: string;
  updated_at: string;
}

export type WoCancellationRequest = {
  id: number;
  wo_id: number;
  requested_by_id: number;
  current_status: string;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REINSTATED' | 'REJECTED';
  reviewed_by_id?: number | null;
  reviewed_at?: string | null;
  review_notes?: string | null;
  created_at: string;
  updated_at: string;
  requested_by_name?: string;
  requested_by_role?: string;
  reviewed_by_name?: string;
};

export type RdStageRevertRequest = {
  id: number;
  wo_id: number;
  requested_by_id: number;
  current_stage: string;
  target_stage: string;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  reviewed_by_id: number | null;
  reviewed_at: string | null;
  review_notes: string | null;
  created_at: string;
  updated_at: string;
  requested_by_name?: string;
  requested_by_email?: string;
  requested_by_role?: string;
  reviewed_by_name?: string;
  wo_number?: string;
  address?: string;
  client_name?: string;
};

export type WoComment = {
  id: number;
  wo_id: number;
  user_id: number;
  comment: string;
  type: 'general' | 'issue' | 'rtv' | 'followup';
  ppw_job_note_status?: string | null;
  ppw_job_note?: string | null;
  ppw_sync_status?: 'pending' | 'synced' | 'failed' | 'error' | 'skipped' | 'disabled' | null;
  ppw_sync_at?: string | null;
  ppw_sync_response?: string | null;
  created_at: string;
  user_name?: string;
  user_role?: string;
};

export type PpwAutomationLog = {
  id: number;
  wo_id: number;
  comment_id?: number | null;
  llc_id?: number | null;
  wo_number?: string | null;
  llc_name?: string | null;
  endpoint_url: string;
  request_payload?: string | null;
  response_status?: number | null;
  response_body?: string | null;
  success: number;
  error_message?: string | null;
  created_at: string;
};

export type WoHistory = {
  id: number;
  wo_id: number;
  user_id: number | null;
  action: string;
  old_status: string | null;
  new_status: string | null;
  details: string | null;
  created_at: string;
  user_name?: string;
};

export type TeamsMessage = {
  id: number;
  sender: string;
  raw_message: string;
  parsed_wo_number: string | null;
  action_taken: string;
  created_at: string;
};

export function checkAndEscalateRtv(database?: Database.Database): number {
  const d = database || getDb();
  const now = new Date();
  
  // Find all WOs in RTV status with an rtv_at timestamp
  const rtvOrders = d.prepare("SELECT * FROM work_orders WHERE status = 'RTV' AND rtv_at IS NOT NULL").all() as WorkOrder[];
  let escalatedCount = 0;

  for (const wo of rtvOrders) {
    if (wo.rtv_at) {
      const rtvMs = parseUsEasternToEpochMs(wo.rtv_at);
      if (rtvMs === null) continue;
      const diffHours = (now.getTime() - rtvMs) / (1000 * 60 * 60);
      
      if (diffHours >= 48) {
        // Issue WO is high priority - elevate priority if not already High or Urgent
        const newPriority = (wo.priority === 'Urgent') ? 'Urgent' : 'High';
        
        d.prepare(`
          UPDATE work_orders 
          SET status = 'Issue', 
              issue_type = 'Client', 
              priority = ?, 
              updated_at = datetime('now', '-5 hours') 
          WHERE id = ?
        `).run(newPriority, wo.id);

        d.prepare(`
          INSERT INTO wo_history (wo_id, action, old_status, new_status, details) 
          VALUES (?, ?, ?, ?, ?)
        `).run(
          wo.id, 
          'Auto-escalated: RTV exceeded 48 hours', 
          'RTV', 
          'Issue', 
          `System automatically escalated this WO to Issue status with ${newPriority} priority after being in RTV stage for >48 hours.`
        );

        escalatedCount++;
      }
    }
  }

  return escalatedCount;
}

export function getSetting(key: string, defaultValue = ''): string {
  const d = getDb();
  const row = d.prepare('SELECT value FROM system_settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? row.value : defaultValue;
}

export function setSetting(key: string, value: string): void {
  const d = getDb();
  d.prepare(`
    INSERT INTO system_settings (key, value, updated_at) 
    VALUES (?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
  `).run(key, value);
}

export function getLlcCros(llcId: number): User[] {
  const d = getDb();
  return d.prepare(`
    SELECT u.id, u.name, u.email, u.role, u.active, u.created_at
    FROM llc_cro_assignments a
    JOIN users u ON a.cro_id = u.id
    WHERE a.llc_id = ? AND u.active = 1
    ORDER BY u.name
  `).all(llcId) as User[];
}

export function getCroLlcs(croId: number, department?: string): LLC[] {
  const d = getDb();
  let query = `
    SELECT l.id, l.name, l.department, l.team_id, l.owner_name, l.owner_email, l.llc_email, l.created_at
    FROM llc_cro_assignments a
    JOIN llcs l ON a.llc_id = l.id
    WHERE a.cro_id = ?
  `;
  const params: any[] = [croId];
  if (department && department !== 'ALL') {
    query += ' AND l.department = ?';
    params.push(department);
  }
  query += ' ORDER BY l.name';
  return d.prepare(query).all(...params) as LLC[];
}

export function setLlcCros(llcId: number, croIds: number[]): void {
  const d = getDb();
  const deleteStmt = d.prepare('DELETE FROM llc_cro_assignments WHERE llc_id = ?');
  const insertStmt = d.prepare('INSERT OR IGNORE INTO llc_cro_assignments (llc_id, cro_id) VALUES (?, ?)');
  
  d.transaction(() => {
    deleteStmt.run(llcId);
    for (const croId of croIds) {
      insertStmt.run(llcId, croId);
    }
  })();
}

export function getLlcClientDiscounts(llcId: number): LlcClientDiscount[] {
  const d = getDb();
  return d.prepare(`
    SELECT lcd.*, c.name as client_name
    FROM llc_client_discounts lcd
    JOIN clients c ON lcd.client_id = c.id
    WHERE lcd.llc_id = ?
    ORDER BY c.name ASC
  `).all(llcId) as LlcClientDiscount[];
}

export function getClientDiscountForLlc(llcId: number, clientId: number): number | null {
  const d = getDb();
  const res = d.prepare(`
    SELECT discount_rate FROM llc_client_discounts WHERE llc_id = ? AND client_id = ?
  `).get(llcId, clientId) as { discount_rate: number } | undefined;
  return res ? res.discount_rate : null;
}

export function setLlcClientDiscounts(llcId: number, discounts: { client_id: number; discount_rate: number }[]): void {
  const d = getDb();
  d.transaction(() => {
    d.prepare('DELETE FROM llc_client_discounts WHERE llc_id = ?').run(llcId);
    const insertStmt = d.prepare(`
      INSERT OR REPLACE INTO llc_client_discounts (llc_id, client_id, discount_rate)
      VALUES (?, ?, ?)
    `);
    const seen = new Set<number>();
    for (const cd of discounts) {
      const cId = Number(cd.client_id);
      const rate = Number(cd.discount_rate);
      if (cId && !seen.has(cId) && !isNaN(rate) && rate >= 0 && rate <= 100) {
        seen.add(cId);
        insertStmt.run(llcId, cId, rate);
      }
    }
  })();
}

export function getWoCros(woId: number): User[] {
  const d = getDb();
  return d.prepare(`
    SELECT u.id, u.name, u.email, u.role, u.active, u.created_at
    FROM wo_cro_assignments wca
    JOIN users u ON wca.cro_id = u.id
    WHERE wca.wo_id = ? AND u.active = 1
    ORDER BY u.name
  `).all(woId) as User[];
}

export function setWoCros(woId: number, croIds: number[]): void {
  const d = getDb();
  const deleteStmt = d.prepare('DELETE FROM wo_cro_assignments WHERE wo_id = ?');
  const insertStmt = d.prepare('INSERT OR IGNORE INTO wo_cro_assignments (wo_id, cro_id) VALUES (?, ?)');
  d.transaction(() => {
    deleteStmt.run(woId);
    for (const croId of croIds) {
      insertStmt.run(woId, croId);
    }
  })();
}

// === CRO TEAMS FUNCTIONS ===

export function getCroTeams(department?: string | null): CroTeam[] {
  const d = getDb();
  let query = `
    SELECT t.*, 
      (SELECT COUNT(*) FROM cro_team_members m WHERE m.team_id = t.id) as member_count,
      (SELECT COUNT(*) FROM llcs l WHERE l.team_id = t.id AND (l.department = t.department)) as llc_count,
      (SELECT COUNT(*) FROM cro_team_clients ctc
       JOIN clients c ON c.id = ctc.client_id
       WHERE ctc.team_id = t.id
         AND (c.department = t.department OR (c.department IS NULL AND t.department = 'PRESERVATION'))
      ) as client_count,
      (SELECT COUNT(*) FROM work_orders wo 
       WHERE (wo.department = t.department OR (wo.department IS NULL AND t.department = 'PRESERVATION'))
         AND (
           wo.assigned_team_id = t.id 
           OR wo.llc_id IN (SELECT id FROM llcs WHERE team_id = t.id AND department = t.department)
           OR (
             NOT EXISTS (SELECT 1 FROM llcs l2 WHERE l2.team_id = t.id AND l2.department = t.department)
             AND wo.client_id IN (
               SELECT ctc.client_id
               FROM cro_team_clients ctc
               JOIN clients c ON c.id = ctc.client_id
               WHERE ctc.team_id = t.id
                 AND (c.department = t.department OR (c.department IS NULL AND t.department = 'PRESERVATION'))
             )
           )
         )
      ) as wo_count
    FROM cro_teams t
  `;
  const params: any[] = [];
  if (department && department !== 'ALL') {
    query += ` WHERE t.department = ?`;
    params.push(department);
  }
  query += ` ORDER BY t.name ASC`;
  const teams = d.prepare(query).all(...params) as CroTeam[];

  const members = d.prepare(`
    SELECT m.team_id, u.id, u.name, u.email
    FROM cro_team_members m
    JOIN cro_teams t ON m.team_id = t.id
    JOIN users u ON m.cro_id = u.id
    WHERE u.active = 1
      AND (u.department = t.department OR u.department = 'ALL')
    ORDER BY u.name ASC
  `).all() as { team_id: number; id: number; name: string; email: string }[];

  const teamLlcs = d.prepare(`
    SELECT l.team_id, l.id, l.name
    FROM llcs l
    JOIN cro_teams t ON l.team_id = t.id
    WHERE l.team_id IS NOT NULL
      AND l.department = t.department
    ORDER BY l.name ASC
  `).all() as { team_id: number; id: number; name: string }[];

  const teamClients = d.prepare(`
    SELECT tc.team_id, c.id, c.name
    FROM cro_team_clients tc
    JOIN cro_teams t ON tc.team_id = t.id
    JOIN clients c ON tc.client_id = c.id
    WHERE (c.department = t.department OR (c.department IS NULL AND t.department = 'PRESERVATION'))
    ORDER BY c.name ASC
  `).all() as { team_id: number; id: number; name: string }[];

  const memberMap = new Map<number, { id: number; name: string; email: string }[]>();
  for (const m of members) {
    if (!memberMap.has(m.team_id)) memberMap.set(m.team_id, []);
    memberMap.get(m.team_id)!.push({ id: m.id, name: m.name, email: m.email });
  }

  const llcMap = new Map<number, { id: number; name: string }[]>();
  for (const l of teamLlcs) {
    if (!llcMap.has(l.team_id)) llcMap.set(l.team_id, []);
    llcMap.get(l.team_id)!.push({ id: l.id, name: l.name });
  }

  const clientMap = new Map<number, { id: number; name: string }[]>();
  for (const c of teamClients) {
    if (!clientMap.has(c.team_id)) clientMap.set(c.team_id, []);
    clientMap.get(c.team_id)!.push({ id: c.id, name: c.name });
  }

  for (const t of teams) {
    t.members = memberMap.get(t.id) || [];
    t.llcs = llcMap.get(t.id) || [];
    t.clients = clientMap.get(t.id) || [];
  }

  return teams;
}

export function getCroTeamById(id: number): CroTeam | null {
  const d = getDb();
  const team = d.prepare('SELECT * FROM cro_teams WHERE id = ?').get(id) as CroTeam | undefined;
  if (!team) return null;

  team.members = d.prepare(`
    SELECT u.id, u.name, u.email
    FROM cro_team_members m
    JOIN users u ON m.cro_id = u.id
    WHERE m.team_id = ? AND u.active = 1
      AND (u.department = ? OR u.department = 'ALL')
    ORDER BY u.name ASC
  `).all(id, team.department) as { id: number; name: string; email: string }[];

  team.llcs = d.prepare(`
    SELECT l.id, l.name
    FROM llcs l
    WHERE l.team_id = ? AND l.department = ?
    ORDER BY l.name ASC
  `).all(id, team.department) as { id: number; name: string }[];

  team.clients = d.prepare(`
    SELECT c.id, c.name
    FROM cro_team_clients tc
    JOIN clients c ON tc.client_id = c.id
    WHERE tc.team_id = ?
      AND (c.department = ? OR (c.department IS NULL AND ? = 'PRESERVATION'))
    ORDER BY c.name ASC
  `).all(id, team.department, team.department) as { id: number; name: string }[];

  return team;
}

export function createCroTeam(
  name: string,
  description: string | null = null,
  croIds: number[] = [],
  llcIds: number[] = [],
  department: string = 'PRESERVATION',
  clientIds: number[] = []
): number {
  const d = getDb();
  let newId = 0;
  d.transaction(() => {
    const res = d.prepare('INSERT INTO cro_teams (name, description, department) VALUES (?, ?, ?)').run(name, description, department);
    newId = Number(res.lastInsertRowid);

    const insMember = d.prepare('INSERT OR IGNORE INTO cro_team_members (team_id, cro_id) VALUES (?, ?)');
    for (const croId of croIds) {
      insMember.run(newId, croId);
    }

    if (llcIds.length > 0) {
      const updateLlc = d.prepare('UPDATE llcs SET team_id = ? WHERE id = ? AND department = ?');
      const updateWoTeam = d.prepare('UPDATE work_orders SET assigned_team_id = ? WHERE llc_id = ? AND (department = ? OR (department IS NULL AND ? = \'PRESERVATION\')) AND (assigned_team_id IS NULL OR assigned_team_id = 0)');
      for (const llcId of llcIds) {
        updateLlc.run(newId, llcId, department);
        updateWoTeam.run(newId, llcId, department, department);
      }
    }

    if (clientIds.length > 0) {
      const insClient = d.prepare('INSERT OR IGNORE INTO cro_team_clients (team_id, client_id) VALUES (?, ?)');
      for (const clientId of clientIds) {
        insClient.run(newId, clientId);
      }
    }
  })();
  return newId;
}

export function updateCroTeam(
  id: number,
  data: { name?: string; description?: string | null; croIds?: number[]; llcIds?: number[]; clientIds?: number[]; department?: string }
): void {
  const d = getDb();
  d.transaction(() => {
    const team = d.prepare('SELECT department FROM cro_teams WHERE id = ?').get(id) as { department: string } | undefined;
    const teamDept = data.department || team?.department || 'PRESERVATION';

    if (data.name !== undefined || data.description !== undefined || data.department !== undefined) {
      d.prepare('UPDATE cro_teams SET name = COALESCE(?, name), description = ?, department = COALESCE(?, department), updated_at = datetime(\'now\') WHERE id = ?')
        .run(data.name, data.description, data.department, id);
    }

    if (data.croIds !== undefined) {
      d.prepare('DELETE FROM cro_team_members WHERE team_id = ?').run(id);
      const insMember = d.prepare('INSERT OR IGNORE INTO cro_team_members (team_id, cro_id) VALUES (?, ?)');
      for (const croId of data.croIds) {
        insMember.run(id, croId);
      }
    }

    if (data.llcIds !== undefined) {
      // Unlink LLCs previously linked to this team
      d.prepare('UPDATE llcs SET team_id = NULL WHERE team_id = ?').run(id);
      const updateLlc = d.prepare('UPDATE llcs SET team_id = ? WHERE id = ? AND department = ?');
      const updateWoTeam = d.prepare('UPDATE work_orders SET assigned_team_id = ? WHERE llc_id = ? AND (department = ? OR (department IS NULL AND ? = \'PRESERVATION\'))');
      for (const llcId of data.llcIds) {
        updateLlc.run(id, llcId, teamDept);
        updateWoTeam.run(id, llcId, teamDept, teamDept);
      }
    }

    if (data.clientIds !== undefined) {
      d.prepare('DELETE FROM cro_team_clients WHERE team_id = ?').run(id);
      const insClient = d.prepare('INSERT OR IGNORE INTO cro_team_clients (team_id, client_id) VALUES (?, ?)');
      for (const clientId of data.clientIds) {
        insClient.run(id, clientId);
      }
    }
  })();
}

export function deleteCroTeam(id: number): void {
  const d = getDb();
  d.transaction(() => {
    d.prepare('UPDATE llcs SET team_id = NULL WHERE team_id = ?').run(id);
    d.prepare('UPDATE work_orders SET assigned_team_id = NULL WHERE assigned_team_id = ?').run(id);
    d.prepare('DELETE FROM cro_team_members WHERE team_id = ?').run(id);
    d.prepare('DELETE FROM cro_team_clients WHERE team_id = ?').run(id);
    d.prepare('DELETE FROM cro_teams WHERE id = ?').run(id);
  })();
}

export function getTeamMembers(teamId: number): User[] {
  const d = getDb();
  return d.prepare(`
    SELECT u.id, u.name, u.email, u.role, u.active, u.created_at
    FROM cro_team_members m
    JOIN users u ON m.cro_id = u.id
    WHERE m.team_id = ? AND u.active = 1
    ORDER BY u.name ASC
  `).all(teamId) as User[];
}

export function getCroTeamsForUser(croId: number): number[] {
  const d = getDb();
  const rows = d.prepare('SELECT team_id FROM cro_team_members WHERE cro_id = ?').all(croId) as { team_id: number }[];
  return rows.map(r => r.team_id);
}

// === QUO (OPENPHONE) & GMAIL TYPES & FUNCTIONS ===

export type QuoAccount = {
  id: number;
  llc_id: number;
  llc_name?: string;
  api_key: string | null;
  webhook_secret: string | null;
  account_name: string | null;
  active: number;
  phone_count?: number;
  created_at: string;
  updated_at: string;
};

export type QuoPhoneNumber = {
  id: number;
  llc_id: number;
  llc_name?: string;
  phone_number: string;
  openphone_id: string | null;
  label: string;
  active: number;
  created_at: string;
  updated_at: string;
};

export type QuoDailyStat = {
  id: number;
  date: string;
  phone_number_id: number;
  phone_number?: string;
  phone_label?: string;
  llc_id: number;
  llc_name?: string;
  total_calls: number;
  messages_sent: number;
  calls_missed: number;
  call_duration_seconds: number;
  last_synced_at: string;
};

export type GmailAccount = {
  id: number;
  llc_id: number;
  llc_name?: string;
  email_address: string;
  label: string;
  app_password?: string | null;
  active: number;
  created_at: string;
  updated_at: string;
};

export type GmailDailyStat = {
  id: number;
  date: string;
  account_id: number;
  email_address?: string;
  email_label?: string;
  llc_id: number;
  llc_name?: string;
  received_count: number;
  sent_count: number;
  replied_count: number;
  drafted_count: number;
  unread_count: number;
  last_synced_at: string;
};

export function getQuoPhoneNumbers(llcId?: number, department?: string): QuoPhoneNumber[] {
  const d = getDb();
  if (llcId) {
    return d.prepare(`
      SELECT qp.*, l.name as llc_name, l.department as llc_department
      FROM quo_phone_numbers qp
      JOIN llcs l ON qp.llc_id = l.id
      WHERE qp.llc_id = ? AND qp.active = 1
      ORDER BY qp.phone_number
    `).all(llcId) as QuoPhoneNumber[];
  }
  let query = `
    SELECT qp.*, l.name as llc_name, l.department as llc_department
    FROM quo_phone_numbers qp
    JOIN llcs l ON qp.llc_id = l.id
    WHERE qp.active = 1
  `;
  const params: any[] = [];
  if (department && department !== 'ALL') {
    query += ' AND l.department = ?';
    params.push(department);
  }
  query += ' ORDER BY l.name, qp.phone_number';
  return d.prepare(query).all(...params) as QuoPhoneNumber[];
}

export function saveQuoPhoneNumber(data: { id?: number; llc_id: number; phone_number: string; label?: string; openphone_id?: string; active?: number }): number {
  const d = getDb();
  if (data.id) {
    d.prepare(`
      UPDATE quo_phone_numbers 
      SET llc_id = ?, phone_number = ?, label = ?, openphone_id = ?, active = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(data.llc_id, data.phone_number.trim(), data.label?.trim() || 'Main Line', data.openphone_id?.trim() || null, data.active ?? 1, data.id);
    return data.id;
  } else {
    const res = d.prepare(`
      INSERT INTO quo_phone_numbers (llc_id, phone_number, label, openphone_id, active)
      VALUES (?, ?, ?, ?, ?)
    `).run(data.llc_id, data.phone_number.trim(), data.label?.trim() || 'Main Line', data.openphone_id?.trim() || null, data.active ?? 1);
    return res.lastInsertRowid as number;
  }
}

export function deleteQuoPhoneNumber(id: number): void {
  const d = getDb();
  d.prepare('DELETE FROM quo_phone_numbers WHERE id = ?').run(id);
}

export function getQuoAccounts(department?: string): (QuoAccount & { phone_count: number })[] {
  const d = getDb();
  let query = `
    SELECT qa.*, l.name as llc_name, l.department as llc_department,
      (SELECT COUNT(*) FROM quo_phone_numbers qp WHERE qp.llc_id = qa.llc_id AND qp.active = 1) as phone_count
    FROM quo_accounts qa
    JOIN llcs l ON qa.llc_id = l.id
  `;
  const params: any[] = [];
  if (department && department !== 'ALL') {
    query += ' WHERE l.department = ?';
    params.push(department);
  }
  query += ' ORDER BY l.name';
  return d.prepare(query).all(...params) as (QuoAccount & { phone_count: number })[];
}

export function getQuoAccount(llcId: number): QuoAccount | undefined {
  const d = getDb();
  return d.prepare(`
    SELECT qa.*, l.name as llc_name
    FROM quo_accounts qa
    JOIN llcs l ON qa.llc_id = l.id
    WHERE qa.llc_id = ?
  `).get(llcId) as QuoAccount | undefined;
}

export function saveQuoAccount(data: { llc_id: number; api_key?: string | null; webhook_secret?: string | null; account_name?: string | null; active?: number }): void {
  const d = getDb();
  d.prepare(`
    INSERT INTO quo_accounts (llc_id, api_key, webhook_secret, account_name, active)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(llc_id) DO UPDATE SET
      api_key = CASE WHEN ? = 1 THEN ? ELSE quo_accounts.api_key END,
      webhook_secret = CASE WHEN ? = 1 THEN ? ELSE quo_accounts.webhook_secret END,
      account_name = COALESCE(?, quo_accounts.account_name),
      active = COALESCE(?, quo_accounts.active),
      updated_at = datetime('now')
  `).run(
    data.llc_id,
    data.api_key !== undefined ? (data.api_key ? data.api_key.trim() : null) : null,
    data.webhook_secret !== undefined ? (data.webhook_secret ? data.webhook_secret.trim() : null) : null,
    data.account_name?.trim() || null,
    data.active ?? 1,
    data.api_key !== undefined ? 1 : 0,
    data.api_key !== undefined ? (data.api_key ? data.api_key.trim() : null) : null,
    data.webhook_secret !== undefined ? 1 : 0,
    data.webhook_secret !== undefined ? (data.webhook_secret ? data.webhook_secret.trim() : null) : null,
    data.account_name?.trim() || null,
    data.active ?? 1
  );
}

export function getGmailAccounts(llcId?: number, department?: string): GmailAccount[] {
  const d = getDb();
  if (llcId) {
    return d.prepare(`
      SELECT ga.*, l.name as llc_name, l.department as llc_department
      FROM gmail_accounts ga
      JOIN llcs l ON ga.llc_id = l.id
      WHERE ga.llc_id = ? AND ga.active = 1
      ORDER BY ga.email_address
    `).all(llcId) as GmailAccount[];
  }
  let query = `
    SELECT ga.*, l.name as llc_name, l.department as llc_department
    FROM gmail_accounts ga
    JOIN llcs l ON ga.llc_id = l.id
    WHERE ga.active = 1
  `;
  const params: any[] = [];
  if (department && department !== 'ALL') {
    query += ' AND l.department = ?';
    params.push(department);
  }
  query += ' ORDER BY l.name, ga.email_address';
  return d.prepare(query).all(...params) as GmailAccount[];
}

export function saveGmailAccount(data: { id?: number; llc_id: number; email_address: string; label?: string; app_password?: string; active?: number }): number {
  const d = getDb();
  if (data.id) {
    d.prepare(`
      UPDATE gmail_accounts 
      SET llc_id = ?, email_address = ?, label = ?, 
          app_password = CASE WHEN ? = 1 THEN ? ELSE gmail_accounts.app_password END,
          active = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      data.llc_id, 
      data.email_address.trim().toLowerCase(), 
      data.label?.trim() || 'Dispatch Inbox', 
      data.app_password !== undefined ? 1 : 0,
      data.app_password?.trim() || null,
      data.active ?? 1, 
      data.id
    );
    return data.id;
  } else {
    const res = d.prepare(`
      INSERT INTO gmail_accounts (llc_id, email_address, label, app_password, active)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      data.llc_id, 
      data.email_address.trim().toLowerCase(), 
      data.label?.trim() || 'Dispatch Inbox', 
      data.app_password?.trim() || null,
      data.active ?? 1
    );
    return res.lastInsertRowid as number;
  }
}

export function deleteGmailAccount(id: number): void {
  const d = getDb();
  d.prepare('DELETE FROM gmail_accounts WHERE id = ?').run(id);
}

export function ensureDailyStatsInitialized(date: string): void {
  const d = getDb();
  // Ensure all active phone numbers have an entry for `date`
  const activeNumbers = d.prepare('SELECT id, llc_id FROM quo_phone_numbers WHERE active = 1').all() as { id: number; llc_id: number }[];
  const insertQuo = d.prepare(`
    INSERT OR IGNORE INTO quo_daily_stats (date, phone_number_id, llc_id, total_calls, messages_sent, calls_missed, call_duration_seconds)
    VALUES (?, ?, ?, 0, 0, 0, 0)
  `);
  for (const n of activeNumbers) {
    insertQuo.run(date, n.id, n.llc_id);
  }

  // Ensure all active gmail accounts have an entry for `date`
  const activeAccounts = d.prepare('SELECT id, llc_id FROM gmail_accounts WHERE active = 1').all() as { id: number; llc_id: number }[];
  const insertGmail = d.prepare(`
    INSERT OR IGNORE INTO gmail_daily_stats (date, account_id, llc_id, received_count, sent_count, replied_count, drafted_count, unread_count)
    VALUES (?, ?, ?, 0, 0, 0, 0, 0)
  `);
  for (const a of activeAccounts) {
    insertGmail.run(date, a.id, a.llc_id);
  }
}

export function getQuoDailyStats(date: string, llcIds?: number[], phoneNumberId?: number): QuoDailyStat[] {
  const d = getDb();
  ensureDailyStatsInitialized(date);
  let query = `
    SELECT qs.*, qp.phone_number, qp.label as phone_label, l.name as llc_name
    FROM quo_daily_stats qs
    JOIN quo_phone_numbers qp ON qs.phone_number_id = qp.id
    JOIN llcs l ON qs.llc_id = l.id
    WHERE qs.date = ?
  `;
  const params: any[] = [date];

  if (phoneNumberId) {
    query += ` AND qs.phone_number_id = ?`;
    params.push(phoneNumberId);
  } else if (llcIds && llcIds.length > 0) {
    query += ` AND qs.llc_id IN (${llcIds.map(() => '?').join(',')})`;
    params.push(...llcIds);
  }

  query += ` ORDER BY l.name, qp.phone_number`;
  return d.prepare(query).all(...params) as QuoDailyStat[];
}

export function getGmailDailyStats(date: string, llcIds?: number[], accountId?: number): GmailDailyStat[] {
  const d = getDb();
  let query = `
    SELECT gs.*, ga.email_address, ga.label as email_label, l.name as llc_name
    FROM gmail_daily_stats gs
    JOIN gmail_accounts ga ON gs.account_id = ga.id
    JOIN llcs l ON gs.llc_id = l.id
    WHERE gs.date = ?
  `;
  const params: any[] = [date];

  if (accountId) {
    query += ` AND gs.account_id = ?`;
    params.push(accountId);
  } else if (llcIds && llcIds.length > 0) {
    query += ` AND gs.llc_id IN (${llcIds.map(() => '?').join(',')})`;
    params.push(...llcIds);
  }

  query += ` ORDER BY l.name, ga.email_address`;
  return d.prepare(query).all(...params) as GmailDailyStat[];
}

export function upsertQuoDailyStats(date: string, phoneNumberId: number, llcId: number, stats: { totalCalls: number; messagesSent: number; callsMissed: number; callDurationSeconds: number }): void {
  const d = getDb();
  d.prepare(`
    INSERT INTO quo_daily_stats (date, phone_number_id, llc_id, total_calls, messages_sent, calls_missed, call_duration_seconds, last_synced_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(date, phone_number_id) DO UPDATE SET
      total_calls = excluded.total_calls,
      messages_sent = excluded.messages_sent,
      calls_missed = excluded.calls_missed,
      call_duration_seconds = excluded.call_duration_seconds,
      last_synced_at = datetime('now')
  `).run(date, phoneNumberId, llcId, stats.totalCalls, stats.messagesSent, stats.callsMissed, stats.callDurationSeconds);
}

export function upsertGmailDailyStats(date: string, accountId: number, llcId: number, stats: { receivedCount: number; sentCount: number; repliedCount: number; draftedCount: number; unreadCount: number }): void {
  const d = getDb();
  d.prepare(`
    INSERT INTO gmail_daily_stats (date, account_id, llc_id, received_count, sent_count, replied_count, drafted_count, unread_count, last_synced_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(date, account_id) DO UPDATE SET
      received_count = excluded.received_count,
      sent_count = excluded.sent_count,
      replied_count = excluded.replied_count,
      drafted_count = excluded.drafted_count,
      unread_count = excluded.unread_count,
      last_synced_at = datetime('now')
  `).run(date, accountId, llcId, stats.receivedCount, stats.sentCount, stats.repliedCount, stats.draftedCount, stats.unreadCount);
}

export function getQuoRangeStats(startDate: string, endDate: string, llcIds?: number[], phoneNumberId?: number): any[] {
  const d = getDb();
  let query = `
    SELECT 
      qs.phone_number_id,
      qp.phone_number,
      qp.label as phone_label,
      l.name as llc_name,
      qs.llc_id,
      SUM(qs.total_calls) as total_calls,
      SUM(qs.messages_sent) as messages_sent,
      SUM(qs.calls_missed) as calls_missed,
      SUM(qs.call_duration_seconds) as call_duration_seconds,
      MAX(qs.last_synced_at) as last_synced_at
    FROM quo_daily_stats qs
    JOIN quo_phone_numbers qp ON qs.phone_number_id = qp.id
    JOIN llcs l ON qs.llc_id = l.id
    WHERE qs.date >= ? AND qs.date <= ?
  `;
  const params: any[] = [startDate, endDate];

  if (phoneNumberId) {
    query += ` AND qs.phone_number_id = ?`;
    params.push(phoneNumberId);
  } else if (llcIds && llcIds.length > 0) {
    query += ` AND qs.llc_id IN (${llcIds.map(() => '?').join(',')})`;
    params.push(...llcIds);
  }

  query += ` GROUP BY qs.phone_number_id, qp.phone_number, qp.label, l.name, qs.llc_id ORDER BY total_calls DESC, l.name`;
  return d.prepare(query).all(...params);
}

export function getGmailRangeStats(startDate: string, endDate: string, llcIds?: number[], accountId?: number): any[] {
  const d = getDb();
  let query = `
    SELECT 
      gs.account_id,
      ga.email_address,
      ga.label as email_label,
      l.name as llc_name,
      gs.llc_id,
      SUM(gs.received_count) as received_count,
      SUM(gs.sent_count) as sent_count,
      SUM(gs.replied_count) as replied_count,
      SUM(gs.drafted_count) as drafted_count,
      MAX(gs.unread_count) as unread_count,
      MAX(gs.last_synced_at) as last_synced_at
    FROM gmail_daily_stats gs
    JOIN gmail_accounts ga ON gs.account_id = ga.id
    JOIN llcs l ON gs.llc_id = l.id
    WHERE gs.date >= ? AND gs.date <= ?
  `;
  const params: any[] = [startDate, endDate];

  if (accountId) {
    query += ` AND gs.account_id = ?`;
    params.push(accountId);
  } else if (llcIds && llcIds.length > 0) {
    query += ` AND gs.llc_id IN (${llcIds.map(() => '?').join(',')})`;
    params.push(...llcIds);
  }

  query += ` GROUP BY gs.account_id, ga.email_address, ga.label, l.name, gs.llc_id ORDER BY received_count DESC, l.name`;
  return d.prepare(query).all(...params);
}

export function getDailyCommunicationTimeline(startDate: string, endDate: string, llcIds?: number[]): any[] {
  const d = getDb();
  let llcQuoClause = '';
  let llcGmailClause = '';
  const quoParams: any[] = [startDate, endDate];
  const gmailParams: any[] = [startDate, endDate];

  if (llcIds && llcIds.length > 0) {
    const placeholders = llcIds.map(() => '?').join(',');
    llcQuoClause = ` AND qs.llc_id IN (${placeholders})`;
    llcGmailClause = ` AND gs.llc_id IN (${placeholders})`;
    quoParams.push(...llcIds);
    gmailParams.push(...llcIds);
  }

  // Get distinct dates in range with activity
  const datesQuery = `
    SELECT DISTINCT date FROM (
      SELECT date FROM quo_daily_stats qs WHERE date >= ? AND date <= ? ${llcQuoClause}
      UNION
      SELECT date FROM gmail_daily_stats gs WHERE date >= ? AND date <= ? ${llcGmailClause}
    ) ORDER BY date ASC
  `;
  const dates = d.prepare(datesQuery).all(...quoParams, ...gmailParams) as { date: string }[];

  const timeline = [];
  for (const { date } of dates) {
    // Quo daily summary
    const qRow = d.prepare(`
      SELECT 
        SUM(total_calls) as total_calls,
        SUM(messages_sent) as messages_sent,
        SUM(calls_missed) as calls_missed,
        SUM(call_duration_seconds) as call_duration_seconds
      FROM quo_daily_stats qs
      WHERE qs.date = ? ${llcQuoClause}
    `).get(date, ...(llcIds && llcIds.length > 0 ? llcIds : [])) as any;

    // Gmail daily summary
    const gRow = d.prepare(`
      SELECT 
        SUM(received_count) as received_count,
        SUM(sent_count) as sent_count,
        SUM(replied_count) as replied_count,
        SUM(unread_count) as unread_count
      FROM gmail_daily_stats gs
      WHERE gs.date = ? ${llcGmailClause}
    `).get(date, ...(llcIds && llcIds.length > 0 ? llcIds : [])) as any;

    timeline.push({
      date,
      total_calls: qRow?.total_calls || 0,
      messages_sent: qRow?.messages_sent || 0,
      calls_missed: qRow?.calls_missed || 0,
      call_duration_seconds: qRow?.call_duration_seconds || 0,
      received_count: gRow?.received_count || 0,
      sent_count: gRow?.sent_count || 0,
      replied_count: gRow?.replied_count || 0,
      unread_count: gRow?.unread_count || 0,
    });
  }

  return timeline;
}

// === DEPARTMENT FUNCTIONS ===

export function getDepartments(): Department[] {
  const d = getDb();
  const depts = d.prepare('SELECT * FROM departments ORDER BY id ASC').all() as Department[];
  for (const dept of depts) {
    const userCount = d.prepare(`
      SELECT COUNT(*) as count FROM users 
      WHERE department = ? AND role != 'SUPER_ADMIN' AND active = 1
    `).get(dept.code) as { count: number };
    dept.user_count = userCount.count;

    const woCount = d.prepare(`
      SELECT COUNT(*) as count FROM work_orders 
      WHERE department = ? OR (department IS NULL AND ? = 'PRESERVATION')
    `).get(dept.code, dept.code) as { count: number };
    dept.wo_count = woCount.count;

    if (!dept.hod_name || !dept.hod_email) {
      const hod = d.prepare(`
        SELECT name, email FROM users WHERE role = 'HOD' AND department = ? AND active = 1 ORDER BY id DESC LIMIT 1
      `).get(dept.code) as { name: string; email: string } | undefined;
      if (hod) {
        dept.hod_name = hod.name;
        dept.hod_email = hod.email;
      }
    }
  }
  return depts;
}

export function getDepartmentByCode(code: string): Department | undefined {
  const d = getDb();
  return d.prepare('SELECT * FROM departments WHERE code = ?').get(code) as Department | undefined;
}

// === RD STAGE REVERT REQUESTS ===

export function getPendingStageRevert(woId: number): RdStageRevertRequest | null {
  const d = getDb();
  const req = d.prepare(`
    SELECT r.*, 
           u.name as requested_by_name, 
           u.email as requested_by_email, 
           u.role as requested_by_role,
           rev.name as reviewed_by_name,
           wo.wo_number,
           wo.address,
           c.name as client_name
    FROM rd_stage_revert_requests r
    JOIN users u ON r.requested_by_id = u.id
    LEFT JOIN users rev ON r.reviewed_by_id = rev.id
    JOIN work_orders wo ON r.wo_id = wo.id
    LEFT JOIN clients c ON wo.client_id = c.id
    WHERE r.wo_id = ? AND r.status = 'PENDING'
    ORDER BY r.created_at DESC LIMIT 1
  `).get(woId) as RdStageRevertRequest | undefined;
  return req || null;
}

export function getStageRevertHistory(woId: number): RdStageRevertRequest[] {
  const d = getDb();
  return d.prepare(`
    SELECT r.*, 
           u.name as requested_by_name, 
           u.email as requested_by_email, 
           u.role as requested_by_role,
           rev.name as reviewed_by_name
    FROM rd_stage_revert_requests r
    JOIN users u ON r.requested_by_id = u.id
    LEFT JOIN users rev ON r.reviewed_by_id = rev.id
    WHERE r.wo_id = ?
    ORDER BY r.created_at DESC
  `).all(woId) as RdStageRevertRequest[];
}

export function getAllPendingStageReverts(croId?: number | null): RdStageRevertRequest[] {
  const d = getDb();
  let query = `
    SELECT r.*, 
           u.name as requested_by_name, 
           u.email as requested_by_email, 
           u.role as requested_by_role,
           wo.wo_number, 
           wo.address, 
           c.name as client_name
    FROM rd_stage_revert_requests r
    JOIN users u ON r.requested_by_id = u.id
    JOIN work_orders wo ON r.wo_id = wo.id
    LEFT JOIN clients c ON wo.client_id = c.id
    WHERE r.status = 'PENDING'
  `;
  const params: any[] = [];
  if (croId) {
    query += ` AND (
      wo.assigned_team_id IN (SELECT team_id FROM cro_team_members WHERE cro_id = ?)
      OR wo.llc_id IN (SELECT id FROM llcs WHERE team_id IN (SELECT team_id FROM cro_team_members WHERE cro_id = ?))
      OR wo.assigned_cro_id = ?
      OR wo.id IN (SELECT wo_id FROM wo_cro_assignments WHERE cro_id = ?)
      OR wo.llc_id IN (SELECT llc_id FROM llc_cro_assignments WHERE cro_id = ?)
    )`;
    params.push(croId, croId, croId, croId, croId);
  }
  query += ` ORDER BY r.created_at ASC`;
  return d.prepare(query).all(...params) as RdStageRevertRequest[];
}

export function getAllStageReverts(statusFilter?: string, limit: number = 50, croId?: number | null): RdStageRevertRequest[] {
  const d = getDb();
  let query = `
    SELECT r.*, 
           u.name as requested_by_name, 
           u.email as requested_by_email, 
           u.role as requested_by_role,
           rev.name as reviewed_by_name,
           wo.wo_number, 
           wo.address, 
           c.name as client_name
    FROM rd_stage_revert_requests r
    JOIN users u ON r.requested_by_id = u.id
    LEFT JOIN users rev ON r.reviewed_by_id = rev.id
    JOIN work_orders wo ON r.wo_id = wo.id
    LEFT JOIN clients c ON wo.client_id = c.id
    WHERE 1=1
  `;
  const params: any[] = [];
  if (statusFilter && statusFilter !== 'ALL') {
    query += ` AND r.status = ?`;
    params.push(statusFilter);
  }
  if (croId) {
    query += ` AND (
      wo.assigned_team_id IN (SELECT team_id FROM cro_team_members WHERE cro_id = ?)
      OR wo.llc_id IN (SELECT id FROM llcs WHERE team_id IN (SELECT team_id FROM cro_team_members WHERE cro_id = ?))
      OR wo.assigned_cro_id = ?
      OR wo.id IN (SELECT wo_id FROM wo_cro_assignments WHERE cro_id = ?)
      OR wo.llc_id IN (SELECT llc_id FROM llc_cro_assignments WHERE cro_id = ?)
    )`;
    params.push(croId, croId, croId, croId, croId);
  }
  query += ` ORDER BY r.created_at DESC LIMIT ?`;
  params.push(limit);
  return d.prepare(query).all(...params) as RdStageRevertRequest[];
}

// === WORK ORDER CONTRACTORS (MULTIPLE CONTRACTORS) ===

export function getWoContractors(woId: number): WoContractor[] {
  const d = getDb();
  return d.prepare(`
    SELECT wc.*, rc.payment_method, rc.payment_details
    FROM wo_contractors wc
    LEFT JOIN rd_contractors rc ON wc.contractor_id = rc.id
    WHERE wc.wo_id = ?
    ORDER BY wc.id ASC
  `).all(woId) as WoContractor[];
}

export function setWoContractors(
  woId: number,
  input: unknown
): void {
  // Validate the complete list before deleting any existing assignments.
  const contractors = normalizeWoContractors(input);
  const d = getDb();
  d.transaction(() => {
    d.prepare('DELETE FROM wo_contractors WHERE wo_id = ?').run(woId);
    const insertStmt = d.prepare(`
      INSERT INTO wo_contractors (wo_id, contractor_id, name, trade, phone, email, notes, is_primary, role)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (let i = 0; i < contractors.length; i++) {
      const c = contractors[i];
      if (c.name && c.name.trim()) {
        const isPrimary = c.is_primary !== undefined ? (c.is_primary ? 1 : 0) : (i === 0 ? 1 : 0);
        insertStmt.run(woId, c.contractor_id || null, c.name.trim(), c.trade?.trim() || null, c.phone?.trim() || null, c.email?.trim() || null, c.notes?.trim() || null, isPrimary, c.role?.trim() || null);
      }
    }
    // Also sync comma-separated vendor_name and primary vendor_phone on work_orders for backward compatibility
    if (contractors.length > 0) {
      const primary = contractors.find(c => c.is_primary) || contractors[0];
      const allNames = contractors.map(c => c.name.trim()).join(', ');
      d.prepare('UPDATE work_orders SET vendor_name = ?, vendor_phone = coalesce(?, vendor_phone), updated_at = datetime(\'now\') WHERE id = ?')
        .run(allNames, primary.phone?.trim() || null, woId);
    }
  })();
}

/**
 * Assigns or replaces the Preservation contractor/crew on a work order.
 * Stores preservation_contractors.id in preservation_contractor_id (never contractor_id, which FKs rd_contractors).
 */
export function setPreservationWoContractor(
  woId: number,
  contractor: {
    preservation_contractor_id?: number | null;
    name: string;
    phone?: string | null;
    notes?: string | null;
  }
): void {
  const cleanName = contractor.name.trim();
  const cleanPhone = contractor.phone?.trim() || null;
  const cleanNotes = contractor.notes?.trim() || null;
  const presId = contractor.preservation_contractor_id ?? null;

  const d = getDb();
  d.transaction(() => {
    d.prepare('DELETE FROM wo_contractors WHERE wo_id = ?').run(woId);
    d.prepare(`
      INSERT INTO wo_contractors (
        wo_id, contractor_id, preservation_contractor_id, name, phone, notes, is_primary, role, assigned_at
      )
      VALUES (?, NULL, ?, ?, ?, ?, 1, 'Primary Contractor', datetime('now', '-5 hours'))
    `).run(woId, presId, cleanName, cleanPhone, cleanNotes);

    d.prepare(`
      UPDATE work_orders
      SET vendor_name = ?, vendor_phone = ?, updated_at = datetime('now', '-5 hours')
      WHERE id = ?
    `).run(cleanName, cleanPhone, woId);
  })();
}

// === WORK ORDER VISIT SCHEDULES & RESCHEDULING ===

export function getWoVisitSchedules(woId: number): WoVisitSchedule[] {
  const d = getDb();
  return d.prepare(`
    SELECT * FROM wo_visit_schedules
    WHERE wo_id = ?
    ORDER BY id DESC
  `).all(woId) as WoVisitSchedule[];
}

export function addWoVisitSchedule(data: {
  wo_id: number;
  contractor_id?: number | null;
  contractor_name?: string | null;
  scheduled_date: string;
  scheduled_time?: string | null;
  reschedule_reason?: string | null;
  user_id: number;
  user_name: string;
}): number {
  const d = getDb();
  let scheduleId = 0;
  d.transaction(() => {
    // Mark any previous active schedule as Rescheduled if there's a reason
    if (data.reschedule_reason) {
      d.prepare("UPDATE wo_visit_schedules SET status = 'Rescheduled' WHERE wo_id = ? AND status = 'Scheduled'").run(data.wo_id);
    }

    const res = d.prepare(`
      INSERT INTO wo_visit_schedules (
        wo_id, contractor_id, contractor_name, scheduled_date, scheduled_time,
        reschedule_reason, rescheduled_by_id, rescheduled_by_name, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Scheduled')
    `).run(
      data.wo_id,
      data.contractor_id || null,
      data.contractor_name || null,
      data.scheduled_date,
      data.scheduled_time || null,
      data.reschedule_reason || null,
      data.user_id,
      data.user_name
    );
    scheduleId = Number(res.lastInsertRowid);

    // Update work_orders table
    if (data.reschedule_reason) {
      d.prepare(`
        UPDATE work_orders 
        SET scheduled_date = ?,
            scheduled_time = ?,
            reschedule_count = coalesce(reschedule_count, 0) + 1,
            last_rescheduled_at = datetime('now'),
            last_rescheduled_reason = ?,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(data.scheduled_date, data.scheduled_time || null, data.reschedule_reason, data.wo_id);
    } else {
      d.prepare(`
        UPDATE work_orders 
        SET scheduled_date = ?,
            scheduled_time = ?,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(data.scheduled_date, data.scheduled_time || null, data.wo_id);
    }
  })();
  return scheduleId;
}

// === PHONE SELLS (CRO BUY / SELL RECORDS & RECEIPTS) ===

export function getWoPhoneSells(woId: number): WoPhoneSell[] {
  const d = getDb();
  const rows = d.prepare(`
    SELECT ps.*, u.name as cro_name
    FROM wo_phone_sells ps
    JOIN users u ON ps.cro_id = u.id
    WHERE ps.wo_id = ?
    ORDER BY ps.created_at DESC
  `).all(woId) as any[];

  return rows.map(r => ({
    ...r,
    item_description: r.item_name || r.description,
    receipt_reference: r.receipt_number,
    item_type: (r.transaction_type || 'sell').toUpperCase(),
    notes: r.receipt_notes || r.notes,
  }));
}

export function addWoPhoneSell(data: {
  wo_id: number;
  cro_id: number;
  cro_name?: string;
  transaction_type?: 'buy' | 'sell';
  item_name: string;
  description?: string;
  amount: number;
  receipt_number?: string;
  receipt_url?: string;
  receipt_filename?: string;
  receipt_notes?: string;
  buyer_seller_name?: string;
  buyer_seller_contact?: string;
  stage_at_sale?: string;
}): number {
  const d = getDb();
  const res = d.prepare(`
    INSERT INTO wo_phone_sells (
      wo_id, cro_id, cro_name, transaction_type, item_name, description, amount,
      receipt_number, receipt_url, receipt_filename, receipt_notes, buyer_seller_name, buyer_seller_contact,
      stage_at_sale
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    data.wo_id,
    data.cro_id,
    data.cro_name || null,
    'sell', // Record Phone Sell only
    data.item_name.trim(),
    data.description?.trim() || null,
    data.amount,
    data.receipt_number?.trim() || null,
    data.receipt_url?.trim() || null,
    data.receipt_filename?.trim() || null,
    data.receipt_notes?.trim() || null,
    data.buyer_seller_name?.trim() || null,
    data.buyer_seller_contact?.trim() || null,
    data.stage_at_sale || null
  );
  return Number(res.lastInsertRowid);
}

export function deleteWoPhoneSell(id: number): void {
  const d = getDb();
  d.prepare('DELETE FROM wo_phone_sells WHERE id = ?').run(id);
}

// === RESIDENTIAL CHILD WORK ORDERS & FINANCIAL AGGREGATIONS ===

export function getChildWorkOrders(parentWoId: number): (WorkOrder & { contractor_names?: string })[] {
  const d = getDb();
  return d.prepare(`
    SELECT cwo.*, 
           c.name as client_name, 
           l.name as llc_name, 
           bdo.name as bdo_name, 
           cro.name as cro_name,
           (SELECT GROUP_CONCAT(wc.name, ', ') FROM wo_contractors wc WHERE wc.wo_id = cwo.id) as contractor_names
    FROM work_orders cwo
    LEFT JOIN clients c ON cwo.client_id = c.id
    LEFT JOIN llcs l ON cwo.llc_id = l.id
    LEFT JOIN users bdo ON cwo.assigned_bdo_id = bdo.id
    LEFT JOIN users cro ON cwo.assigned_cro_id = cro.id
    WHERE cwo.parent_wo_id = ?
    ORDER BY cwo.id ASC
  `).all(parentWoId) as (WorkOrder & { contractor_names?: string })[];
}

export function getParentWorkOrder(childWoId: number): WorkOrder | null {
  const d = getDb();
  const row = d.prepare(`
    SELECT pwo.*, c.name as client_name, l.name as llc_name
    FROM work_orders cwo
    JOIN work_orders pwo ON cwo.parent_wo_id = pwo.id
    LEFT JOIN clients c ON pwo.client_id = c.id
    LEFT JOIN llcs l ON pwo.llc_id = l.id
    WHERE cwo.id = ?
  `).get(childWoId) as WorkOrder | undefined;
  return row || null;
}

export function getNextChildWoNumber(parentWoId: number): string {
  const d = getDb();
  const parent = d.prepare('SELECT wo_number FROM work_orders WHERE id = ?').get(parentWoId) as { wo_number: string } | undefined;
  if (!parent) return '';
  const countRow = d.prepare('SELECT COUNT(*) as count FROM work_orders WHERE parent_wo_id = ?').get(parentWoId) as { count: number };
  const nextNum = (countRow?.count || 0) + 1;
  return `${parent.wo_number}-C${nextNum}`;
}

export function getProjectFinancials(woId: number) {
  const d = getDb();
  const wo = d.prepare('SELECT id, parent_wo_id FROM work_orders WHERE id = ?').get(woId) as { id: number; parent_wo_id: number | null } | undefined;
  if (!wo) return null;

  const rootId = wo.parent_wo_id || wo.id;
  const allWos = d.prepare(`
    SELECT id, wo_number, invoice_amount, client_invoice_amount, contractor_payment, status, rd_stage
    FROM work_orders
    WHERE id = ? OR parent_wo_id = ?
  `).all(rootId, rootId) as {
    id: number;
    wo_number: string;
    invoice_amount: number | null;
    client_invoice_amount: number | null;
    contractor_payment: number | null;
    status: string;
    rd_stage: string | null;
  }[];

  if (!allWos || allWos.length === 0) return null;

  const allIds = allWos.map(w => w.id);
  const placeholders = allIds.map(() => '?').join(',');

  const phoneSellsTotal = (d.prepare(`
    SELECT COALESCE(SUM(amount), 0) as total FROM wo_phone_sells WHERE wo_id IN (${placeholders})
  `).get(...allIds) as { total: number }).total;

  const paymentRequestsTotal = (d.prepare(`
    SELECT COALESCE(SUM(amount), 0) as total FROM payment_requests WHERE wo_id IN (${placeholders}) AND status != 'REJECTED'
  `).get(...allIds) as { total: number }).total;

  const total_approved_amount = allWos.reduce((sum, w) => sum + (Number(w.invoice_amount) || 0), 0);
  const total_client_invoice = allWos.reduce((sum, w) => sum + (Number(w.client_invoice_amount ?? w.invoice_amount) || 0), 0);
  const total_contractor_payment = allWos.reduce((sum, w) => sum + (Number(w.contractor_payment) || 0), 0);
  const total_phone_sells = phoneSellsTotal;
  const total_payment_requests = paymentRequestsTotal;

  const net_project_margin = total_client_invoice - total_contractor_payment - total_phone_sells;
  const margin_percentage = total_client_invoice > 0 ? (net_project_margin / total_client_invoice) * 100 : 0;

  const childrenOnly = allWos.filter(w => w.id !== rootId);
  const child_count = childrenOnly.length;
  const completed_children = childrenOnly.filter(w => w.status === 'Closed' || w.status === 'Paid & Closed' || w.rd_stage === 'Closed').length;

  return {
    root_wo_id: rootId,
    total_approved_amount,
    total_client_invoice,
    total_contractor_payment,
    total_phone_sells,
    total_payment_requests,
    net_project_margin,
    margin_percentage,
    child_count,
    completed_children,
  };
}

// === PAYMENT REQUESTS & QUEUE ===

export function getPaymentRequests(filters?: {
  wo_id?: number;
  status?: string;
  department?: string;
  batch_id?: string;
  limit?: number;
}): PaymentRequest[] {
  const d = getDb();
  let query = `
    SELECT pr.*, 
           wo.wo_number, 
           wo.address as wo_address, 
           wo.department,
           c.name as client_name, 
           l.name as llc_name,
           l.owner_name as llc_owner_name,
           l.owner_email as llc_owner_email,
           l.llc_email,
           req.name as requested_by_name,
           req.role as requested_by_role,
           proc.name as processed_by_name
    FROM payment_requests pr
    JOIN work_orders wo ON pr.wo_id = wo.id
    LEFT JOIN clients c ON wo.client_id = c.id
    LEFT JOIN llcs l ON wo.llc_id = l.id
    JOIN users req ON pr.requested_by_id = req.id
    LEFT JOIN users proc ON pr.processed_by_id = proc.id
    WHERE 1=1
  `;
  const params: any[] = [];

  if (filters?.wo_id) {
    query += ' AND pr.wo_id = ?';
    params.push(filters.wo_id);
  }
  if (filters?.status && filters.status !== 'ALL') {
    query += ' AND pr.status = ?';
    params.push(filters.status);
  }
  if (filters?.department && filters.department !== 'ALL') {
    query += ' AND (wo.department = ? OR (wo.department IS NULL AND ? = \'PRESERVATION\'))';
    params.push(filters.department, filters.department);
  }
  if (filters?.batch_id) {
    query += ' AND pr.batch_id = ?';
    params.push(filters.batch_id);
  }

  query += ' ORDER BY pr.created_at DESC';
  if (filters?.limit) {
    query += ' LIMIT ?';
    params.push(filters.limit);
  }

  return d.prepare(query).all(...params) as PaymentRequest[];
}

export function createPaymentRequest(data: {
  wo_id: number;
  requested_by_id: number;
  category: 'Advance payment' | 'Partial payment' | 'Final Payment';
  amount: number;
  payee_type?: string;
  payee_name: string;
  payment_method?: string;
  payment_details?: string;
  notes?: string;
}): number {
  const d = getDb();
  const res = d.prepare(`
    INSERT INTO payment_requests (
      wo_id, requested_by_id, category, amount, payee_type, payee_name,
      payment_method, payment_details, notes, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'QUEUED')
  `).run(
    data.wo_id,
    data.requested_by_id,
    data.category,
    data.amount,
    data.payee_type || 'Contractor',
    data.payee_name.trim(),
    data.payment_method?.trim() || null,
    data.payment_details?.trim() || null,
    data.notes?.trim() || null
  );
  return Number(res.lastInsertRowid);
}

export function updatePaymentRequest(
  id: number,
  data: {
    status?: string;
    batch_id?: string;
    accounting_notes?: string;
    processed_by_id?: number;
    email_sent?: number;
    email_sent_at?: string;
    email_recipient?: string;
  }
): void {
  const d = getDb();
  const sets: string[] = ['updated_at = datetime(\'now\')'];
  const params: any[] = [];

  if (data.status !== undefined) {
    sets.push('status = ?');
    params.push(data.status);
  }
  if (data.batch_id !== undefined) {
    sets.push('batch_id = ?');
    params.push(data.batch_id);
  }
  if (data.accounting_notes !== undefined) {
    sets.push('accounting_notes = ?');
    params.push(data.accounting_notes);
  }
  if (data.processed_by_id !== undefined) {
    sets.push('processed_by_id = ?');
    sets.push('processed_at = datetime(\'now\')');
    params.push(data.processed_by_id);
  }
  if (data.email_sent !== undefined) {
    sets.push('email_sent = ?');
    params.push(data.email_sent);
  }
  if (data.email_sent_at !== undefined) {
    sets.push('email_sent_at = ?');
    params.push(data.email_sent_at);
  }
  if (data.email_recipient !== undefined) {
    sets.push('email_recipient = ?');
    params.push(data.email_recipient);
  }

  params.push(id);
  d.prepare(`UPDATE payment_requests SET ${sets.join(', ')} WHERE id = ?`).run(...params);
}

// === EMAIL LOGS & AUDIT ===

export function getEmailLogs(limit: number = 50): EmailLog[] {
  const d = getDb();
  return d.prepare(`
    SELECT * FROM email_logs
    ORDER BY sent_at DESC LIMIT ?
  `).all(limit) as EmailLog[];
}

export function addEmailLog(data: {
  batch_id?: string | null;
  wo_id?: number | null;
  sender_email: string;
  recipient_email: string;
  cc_email?: string | null;
  subject: string;
  body_text: string;
  body_html?: string | null;
  status?: string;
  error_message?: string | null;
}): number {
  const d = getDb();
  const res = d.prepare(`
    INSERT INTO email_logs (
      batch_id, wo_id, sender_email, recipient_email, cc_email,
      subject, body_text, body_html, status, error_message
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    data.batch_id || null,
    data.wo_id || null,
    data.sender_email,
    data.recipient_email,
    data.cc_email || null,
    data.subject,
    data.body_text,
    data.body_html || null,
    data.status || 'SENT',
    data.error_message || null
  );
  return Number(res.lastInsertRowid);
}

// === CLIENT REPRESENTATIVES ===

export function getClientRepresentatives(clientId: number): ClientRepresentative[] {
  const d = getDb();
  return d.prepare(`
    SELECT cr.*, cr.role_or_title as title, u.name as created_by_name
    FROM client_representatives cr
    LEFT JOIN users u ON cr.created_by = u.id
    WHERE cr.client_id = ?
    ORDER BY cr.name ASC
  `).all(clientId) as ClientRepresentative[];
}

export function addClientRepresentative(data: {
  client_id: number;
  name: string;
  email?: string | null;
  phone?: string | null;
  role_or_title?: string | null;
  notes?: string | null;
  created_by?: number | null;
}): number {
  const d = getDb();
  const res = d.prepare(`
    INSERT INTO client_representatives (
      client_id, name, email, phone, role_or_title, notes, created_by,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now', '-5 hours'), datetime('now', '-5 hours'))
  `).run(
    data.client_id,
    data.name.trim(),
    data.email?.trim() || null,
    data.phone?.trim() || null,
    data.role_or_title?.trim() || null,
    data.notes?.trim() || null,
    data.created_by || null
  );
  return Number(res.lastInsertRowid);
}

export function deleteClientRepresentative(id: number): void {
  const d = getDb();
  d.prepare('DELETE FROM client_representatives WHERE id = ?').run(id);
}

export type LLCDocument = {
  id: number;
  llc_id: number;
  title: string;
  document_type: string;
  file_name: string;
  file_url: string;
  file_size: number;
  mime_type?: string | null;
  uploaded_by_id?: number | null;
  uploaded_by_name?: string | null;
  uploader_name?: string | null;
  notes?: string | null;
  created_at: string;
  updated_at: string;
};

export function getLlcDocuments(llcId: number): LLCDocument[] {
  const d = getDb();
  return d.prepare(`
    SELECT ld.*, u.name as uploader_name
    FROM llc_documents ld
    LEFT JOIN users u ON ld.uploaded_by_id = u.id
    WHERE ld.llc_id = ?
    ORDER BY ld.created_at DESC
  `).all(llcId) as LLCDocument[];
}

export function addLlcDocument(data: {
  llc_id: number;
  title: string;
  document_type: string;
  file_name: string;
  file_url: string;
  file_size?: number;
  mime_type?: string | null;
  uploaded_by_id?: number | null;
  uploaded_by_name?: string | null;
  notes?: string | null;
}): number {
  const d = getDb();
  const res = d.prepare(`
    INSERT INTO llc_documents (
      llc_id, title, document_type, file_name, file_url, file_size,
      mime_type, uploaded_by_id, uploaded_by_name, notes,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', '-5 hours'), datetime('now', '-5 hours'))
  `).run(
    data.llc_id,
    data.title.trim(),
    data.document_type.trim(),
    data.file_name.trim(),
    data.file_url.trim(),
    data.file_size || 0,
    data.mime_type || null,
    data.uploaded_by_id || null,
    data.uploaded_by_name || null,
    data.notes?.trim() || null
  );
  return Number(res.lastInsertRowid);
}

export function deleteLlcDocument(id: number): LLCDocument | null {
  const d = getDb();
  const doc = d.prepare('SELECT * FROM llc_documents WHERE id = ?').get(id) as LLCDocument | undefined;
  if (!doc) return null;
  d.prepare('DELETE FROM llc_documents WHERE id = ?').run(id);
  return doc;
}

// ----------------------------------------------------
// Preservation Contractors & Crews
// ----------------------------------------------------
export type PreservationContractor = {
  id: number;
  llc_id: number;
  llc_name?: string | null;
  name: string;
  phone?: string | null;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  vendor_packet_url?: string | null;
  vendor_packet_name?: string | null;
  vendor_packet_size?: number | null;
  vendor_packet_uploaded_at?: string | null;
  status: 'Active' | 'Inactive' | 'Pending Packet';
  notes?: string | null;
  department: string;
  created_by_id?: number | null;
  created_by_name?: string | null;
  created_at: string;
  updated_at: string;
};

export function getCroAssignedLlcIds(croId: number): number[] {
  const d = getDb();
  const rows = d.prepare(`
    SELECT llc_id FROM llc_cro_assignments WHERE cro_id = ?
    UNION
    SELECT l.id as llc_id FROM llcs l JOIN cro_team_members ctm ON l.team_id = ctm.team_id WHERE ctm.cro_id = ?
  `).all(croId, croId) as { llc_id: number }[];
  return rows.map(r => r.llc_id);
}

export function getPreservationContractors(options?: {
  allowedLlcIds?: number[] | null;
  filterLlcId?: number | null;
  search?: string | null;
  status?: string | null;
}): PreservationContractor[] {
  const d = getDb();
  let query = `
    SELECT pc.*, l.name as llc_name
    FROM preservation_contractors pc
    LEFT JOIN llcs l ON pc.llc_id = l.id
    WHERE pc.department = 'PRESERVATION'
  `;
  const params: any[] = [];

  // Scoped LLC filtering for CRO (if provided)
  if (options?.allowedLlcIds !== undefined && options?.allowedLlcIds !== null) {
    if (options.allowedLlcIds.length === 0) {
      // If CRO has no assigned LLCs, they see no crews
      return [];
    }
    const placeholders = options.allowedLlcIds.map(() => '?').join(',');
    query += ` AND pc.llc_id IN (${placeholders})`;
    params.push(...options.allowedLlcIds);
  }

  // Filter by single LLC
  if (options?.filterLlcId) {
    query += ` AND pc.llc_id = ?`;
    params.push(options.filterLlcId);
  }

  // Filter by status
  if (options?.status && options.status !== 'ALL') {
    query += ` AND pc.status = ?`;
    params.push(options.status);
  }

  // Search keyword (name, phone, address)
  if (options?.search && options.search.trim()) {
    const s = `%${options.search.trim()}%`;
    query += ` AND (pc.name LIKE ? OR pc.phone LIKE ? OR pc.address LIKE ?)`;
    params.push(s, s, s);
  }

  query += ` ORDER BY pc.name COLLATE NOCASE ASC`;
  return d.prepare(query).all(...params) as PreservationContractor[];
}

export function getPreservationContractorById(id: number): PreservationContractor | null {
  const d = getDb();
  const contractor = d.prepare(`
    SELECT pc.*, l.name as llc_name
    FROM preservation_contractors pc
    LEFT JOIN llcs l ON pc.llc_id = l.id
    WHERE pc.id = ?
  `).get(id) as PreservationContractor | undefined;
  return contractor || null;
}

export function addPreservationContractor(data: {
  llc_id: number;
  name: string;
  phone?: string | null;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  vendor_packet_url?: string | null;
  vendor_packet_name?: string | null;
  vendor_packet_size?: number | null;
  vendor_packet_uploaded_at?: string | null;
  status?: string;
  notes?: string | null;
  created_by_id?: number | null;
  created_by_name?: string | null;
}): number {
  const d = getDb();
  const res = d.prepare(`
    INSERT INTO preservation_contractors (
      llc_id, name, phone, address, latitude, longitude,
      vendor_packet_url, vendor_packet_name, vendor_packet_size, vendor_packet_uploaded_at,
      status, notes, department,
      created_by_id, created_by_name,
      created_at, updated_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, 'PRESERVATION',
      ?, ?,
      datetime('now', '-5 hours'), datetime('now', '-5 hours')
    )
  `).run(
    data.llc_id,
    data.name.trim(),
    data.phone?.trim() || null,
    data.address?.trim() || null,
    data.latitude !== undefined ? data.latitude : null,
    data.longitude !== undefined ? data.longitude : null,
    data.vendor_packet_url || null,
    data.vendor_packet_name || null,
    data.vendor_packet_size || 0,
    data.vendor_packet_uploaded_at || null,
    data.status || 'Active',
    data.notes?.trim() || null,
    data.created_by_id || null,
    data.created_by_name || null
  );
  return Number(res.lastInsertRowid);
}

export function updatePreservationContractor(
  id: number,
  data: Partial<{
    llc_id: number;
    name: string;
    phone: string | null;
    address: string | null;
    latitude: number | null;
    longitude: number | null;
    vendor_packet_url: string | null;
    vendor_packet_name: string | null;
    vendor_packet_size: number | null;
    vendor_packet_uploaded_at: string | null;
    status: 'Active' | 'Inactive' | 'Pending Packet';
    notes: string | null;
  }>
): boolean {
  const d = getDb();
  const fields: string[] = [];
  const params: any[] = [];

  if (data.llc_id !== undefined) {
    fields.push('llc_id = ?');
    params.push(data.llc_id);
  }
  if (data.name !== undefined) {
    fields.push('name = ?');
    params.push(data.name.trim());
  }
  if (data.phone !== undefined) {
    fields.push('phone = ?');
    params.push(data.phone?.trim() || null);
  }
  if (data.address !== undefined) {
    fields.push('address = ?');
    params.push(data.address?.trim() || null);
  }
  if (data.latitude !== undefined) {
    fields.push('latitude = ?');
    params.push(data.latitude);
  }
  if (data.longitude !== undefined) {
    fields.push('longitude = ?');
    params.push(data.longitude);
  }
  if (data.vendor_packet_url !== undefined) {
    fields.push('vendor_packet_url = ?');
    params.push(data.vendor_packet_url);
  }
  if (data.vendor_packet_name !== undefined) {
    fields.push('vendor_packet_name = ?');
    params.push(data.vendor_packet_name);
  }
  if (data.vendor_packet_size !== undefined) {
    fields.push('vendor_packet_size = ?');
    params.push(data.vendor_packet_size);
  }
  if (data.vendor_packet_uploaded_at !== undefined) {
    fields.push('vendor_packet_uploaded_at = ?');
    params.push(data.vendor_packet_uploaded_at);
  }
  if (data.status !== undefined) {
    fields.push('status = ?');
    params.push(data.status);
  }
  if (data.notes !== undefined) {
    fields.push('notes = ?');
    params.push(data.notes?.trim() || null);
  }

  if (fields.length === 0) return false;

  fields.push("updated_at = datetime('now', '-5 hours')");
  params.push(id);

  const res = d.prepare(`
    UPDATE preservation_contractors
    SET ${fields.join(', ')}
    WHERE id = ?
  `).run(...params);

  return res.changes > 0;
}

export function deletePreservationContractor(id: number): PreservationContractor | null {
  const d = getDb();
  const contractor = getPreservationContractorById(id);
  if (!contractor) return null;
  d.prepare('DELETE FROM preservation_contractors WHERE id = ?').run(id);
  return contractor;
}

// === MULTI-DEPARTMENT PLANNING & KANBAN TASKS ===

export function getItTasks(filter?: { status?: string; assigned_to_id?: number; search?: string; department?: string }): ItTask[] {
  const d = getDb();
  let query = `
    SELECT 
      t.*,
      u_assign.name as assigned_to_name,
      u_assign.email as assigned_to_email,
      u_creator.name as created_by_name,
      (SELECT COUNT(*) FROM it_task_comments c WHERE c.task_id = t.id) as comment_count
    FROM it_tasks t
    LEFT JOIN users u_assign ON t.assigned_to_id = u_assign.id
    LEFT JOIN users u_creator ON t.created_by_id = u_creator.id
    WHERE 1=1
  `;
  const params: any[] = [];

  if (filter?.department && filter.department !== 'ALL') {
    query += ' AND t.department = ?';
    params.push(filter.department);
  }
  if (filter?.status) {
    query += ' AND t.status = ?';
    params.push(filter.status);
  }
  if (filter?.assigned_to_id) {
    query += ' AND t.assigned_to_id = ?';
    params.push(filter.assigned_to_id);
  }
  if (filter?.search) {
    query += ' AND (t.title LIKE ? OR t.description LIKE ? OR t.tags LIKE ?)';
    const term = `%${filter.search}%`;
    params.push(term, term, term);
  }

  query += ' ORDER BY t.status ASC, t.position ASC, t.updated_at DESC';

  return d.prepare(query).all(...params) as ItTask[];
}

export function getItTaskById(id: number): ItTask | undefined {
  const d = getDb();
  return d.prepare(`
    SELECT 
      t.*,
      u_assign.name as assigned_to_name,
      u_assign.email as assigned_to_email,
      u_creator.name as created_by_name,
      (SELECT COUNT(*) FROM it_task_comments c WHERE c.task_id = t.id) as comment_count
    FROM it_tasks t
    LEFT JOIN users u_assign ON t.assigned_to_id = u_assign.id
    LEFT JOIN users u_creator ON t.created_by_id = u_creator.id
    WHERE t.id = ?
  `).get(id) as ItTask | undefined;
}

export function createItTask(task: {
  title: string;
  description?: string | null;
  status?: ItTaskStatus;
  priority?: ItTaskPriority;
  assigned_to_id?: number | null;
  created_by_id: number;
  due_date?: string | null;
  tags?: string | null;
  department?: string;
}): number {
  const d = getDb();
  const status = task.status || 'TODO';
  const priority = task.priority || 'Medium';
  const department = task.department || 'IT_SYSTEMS';

  const maxPos = d.prepare('SELECT COALESCE(MAX(position), -1) as max_pos FROM it_tasks WHERE status = ? AND department = ?').get(status, department) as { max_pos: number };
  const position = maxPos.max_pos + 1;

  const res = d.prepare(`
    INSERT INTO it_tasks (title, description, status, priority, assigned_to_id, created_by_id, due_date, position, tags, department, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', '-5 hours'), datetime('now', '-5 hours'))
  `).run(
    task.title.trim(),
    task.description?.trim() || null,
    status,
    priority,
    task.assigned_to_id || null,
    task.created_by_id,
    task.due_date || null,
    position,
    task.tags?.trim() || null,
    department
  );

  return Number(res.lastInsertRowid);
}

export function updateItTask(id: number, fields: Partial<ItTask>): boolean {
  const d = getDb();
  const updates: string[] = [];
  const params: any[] = [];

  if (fields.title !== undefined) {
    updates.push('title = ?');
    params.push(fields.title.trim());
  }
  if (fields.description !== undefined) {
    updates.push('description = ?');
    params.push(fields.description?.trim() || null);
  }
  if (fields.status !== undefined) {
    updates.push('status = ?');
    params.push(fields.status);
    if (fields.status === 'DONE') {
      updates.push("completed_at = datetime('now', '-5 hours')");
    } else {
      updates.push('completed_at = NULL');
    }
  }
  if (fields.priority !== undefined) {
    updates.push('priority = ?');
    params.push(fields.priority);
  }
  if (fields.assigned_to_id !== undefined) {
    updates.push('assigned_to_id = ?');
    params.push(fields.assigned_to_id || null);
  }
  if (fields.due_date !== undefined) {
    updates.push('due_date = ?');
    params.push(fields.due_date || null);
  }
  if (fields.position !== undefined) {
    updates.push('position = ?');
    params.push(fields.position);
  }
  if (fields.tags !== undefined) {
    updates.push('tags = ?');
    params.push(fields.tags?.trim() || null);
  }
  if (fields.department !== undefined) {
    updates.push('department = ?');
    params.push(fields.department);
  }

  if (updates.length === 0) return false;

  updates.push("updated_at = datetime('now', '-5 hours')");
  params.push(id);

  const res = d.prepare(`
    UPDATE it_tasks
    SET ${updates.join(', ')}
    WHERE id = ?
  `).run(...params);

  return res.changes > 0;
}

export function deleteItTask(id: number): boolean {
  const d = getDb();
  const res = d.prepare('DELETE FROM it_tasks WHERE id = ?').run(id);
  return res.changes > 0;
}

export function reorderItTask(id: number, status: ItTaskStatus, position: number): boolean {
  const d = getDb();
  const completedAt = status === 'DONE' ? "datetime('now', '-5 hours')" : "NULL";
  const res = d.prepare(`
    UPDATE it_tasks 
    SET status = ?, position = ?, completed_at = ${completedAt}, updated_at = datetime('now', '-5 hours')
    WHERE id = ?
  `).run(status, position, id);
  return res.changes > 0;
}

export function getItTaskComments(taskId: number): ItTaskComment[] {
  const d = getDb();
  return d.prepare(`
    SELECT 
      c.*,
      u.name as user_name,
      u.email as user_email
    FROM it_task_comments c
    JOIN users u ON c.user_id = u.id
    WHERE c.task_id = ?
    ORDER BY c.created_at ASC
  `).all(taskId) as ItTaskComment[];
}

export function addItTaskComment(taskId: number, userId: number, comment: string): number {
  const d = getDb();
  const res = d.prepare(`
    INSERT INTO it_task_comments (task_id, user_id, comment, created_at)
    VALUES (?, ?, ?, datetime('now', '-5 hours'))
  `).run(taskId, userId, comment.trim());

  d.prepare("UPDATE it_tasks SET updated_at = datetime('now', '-5 hours') WHERE id = ?").run(taskId);

  return Number(res.lastInsertRowid);
}

export function getDepartmentStaff(department: string): User[] {
  const d = getDb();
  if (department === 'IT_SYSTEMS') {
    return d.prepare(`
      SELECT id, name, email, role, department, active, created_at
      FROM users
      WHERE (department = 'IT_SYSTEMS' OR department = 'ALL' OR role = 'SUPER_ADMIN') AND active = 1
      ORDER BY name ASC
    `).all() as User[];
  }
  return d.prepare(`
    SELECT id, name, email, role, department, active, created_at
    FROM users
    WHERE (department = ? OR department = 'ALL' OR role = 'SUPER_ADMIN') AND active = 1
    ORDER BY name ASC
  `).all(department) as User[];
}

// Aliases for Planning Board
export const getPlanningTasks = getItTasks;
export const getPlanningTaskById = getItTaskById;
export const createPlanningTask = createItTask;
export const updatePlanningTask = updateItTask;
export const deletePlanningTask = deleteItTask;
export const reorderPlanningTask = reorderItTask;
export const getPlanningTaskComments = getItTaskComments;
export const addPlanningTaskComment = addItTaskComment;

export function getItOfficers(): { id: number; name: string; email: string; role: string; department: string }[] {
  const d = getDb();
  return d.prepare(`
    SELECT id, name, email, role, department
    FROM users
    WHERE (department = 'IT_SYSTEMS' OR department = 'ALL' OR role = 'SUPER_ADMIN')
      AND active = 1
    ORDER BY role = 'SUPER_ADMIN' DESC, role = 'HOD' DESC, name ASC
  `).all() as { id: number; name: string; email: string; role: string; department: string }[];
}


