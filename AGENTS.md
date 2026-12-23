<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# ⚡ WINGROW (WINBDO) AGENT RULES & KNOWLEDGE BASE INTEGRATION

> **CRITICAL DIRECTIVE FOR ALL AI AGENTS (Cursor, Windsurf, Claude Code, Antigravity, Copilot, etc.):**  
> Before analyzing or modifying ANY code in this repository, **YOU MUST READ [PROJECT_KNOWLEDGE_BASE.md](PROJECT_KNOWLEDGE_BASE.md)**.
> It contains the complete architectural blueprint, database schema, multi-department rules, role-based access control, workflows, and integrations for this project.

---

## 🎯 KEY PRINCIPLES & CONSTRAINTS

1. **SINGLE SOURCE OF TRUTH:**
   - Refer to [`PROJECT_KNOWLEDGE_BASE.md`](PROJECT_KNOWLEDGE_BASE.md) for module descriptions, database tables, and API contracts.
   - Do NOT guess the architecture.

2. **LIVING KNOWLEDGE BASE REQUIREMENT:**
   - Whenever you make changes to:
     - Database schema (`src/lib/db.ts`)
     - API endpoints (`src/app/api/`)
     - Workflow rules or statuses
     - Integrations or background services
     - Global CSS or reusable components
   - **YOU MUST UPDATE [`PROJECT_KNOWLEDGE_BASE.md`](PROJECT_KNOWLEDGE_BASE.md)** and append your change to Section 15 (Changelog).

3. **STYLING RESTRICTION (STRICT):**
   - **DO NOT INSTALL OR USE TAILWINDCSS.**
   - All styling must be Vanilla CSS using design variables defined in `src/app/globals.css` (deep navy dark mode: `--bg-primary: #0a0e1a`, etc.).

4. **DATABASE CONVENTIONS (SQLITE):**
   - The database is `winbdo.db` powered by `better-sqlite3` in WAL mode with foreign keys enabled.
   - **NO ORM / CLI MIGRATIONS.** Migrations are executed in-code inside `initializeDb(db)` in `src/lib/db.ts`.
   - Never drop or delete `winbdo.db`. Always use safe schema alterations (`PRAGMA table_info` before `ALTER TABLE ADD COLUMN`).

5. **TIMEZONE STANDARDIZATION:**
   - Always format and display dates/times in **US Time (UTC - 5)** using `src/lib/timezone.ts`. Never use raw machine local time.

6. **MULTI-DEPARTMENT AWARENESS:**
   - Preserve separation of the 3 departments:
     - `PRESERVATION`: Property preservation, 20+ statuses, PPW Job Note updates.
     - `RESIDENTIAL_DEVELOPMENT` (RD): 6-stage linear pipeline (`Imported` -> `Assigned` -> `Scheduled` -> `In progress` -> `RFO` -> `Closed`), Revert requests, Contractors, Permits.
     - `COMMERCIAL`: Commercial projects, Bids, Subcontractors.
