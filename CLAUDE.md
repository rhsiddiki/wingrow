# CLAUDE.md — WinGrow / WinBDO Project Guide

> **MANDATORY FOR CLAUDE CODE:**  
> Read the complete architectural blueprint in [PROJECT_KNOWLEDGE_BASE.md](PROJECT_KNOWLEDGE_BASE.md) before modifying any files.  
> Whenever you modify code, schema, workflows, or APIs, **update [PROJECT_KNOWLEDGE_BASE.md](PROJECT_KNOWLEDGE_BASE.md)** and log your changes in Section 15.

@AGENTS.md

## Quick Commands
- Development server: `npm run dev` (Runs Next.js 15 on Turbopack at port 3000)
- Production build: `npm run build`
- Type checking: `node ./node_modules/typescript/bin/tsc --noEmit`

## Architectural Summary
- **Framework:** Next.js 15 (App Router, Turbopack, React 19, TypeScript 5.7)
- **Database:** SQLite (`winbdo.db`) via `better-sqlite3` in WAL mode with runtime migrations in `src/lib/db.ts`. No ORM or CLI migrations.
- **Styling:** Vanilla CSS (`src/app/globals.css`). **NEVER use TailwindCSS.**
- **Auth:** JWT (`jose`) in `auth_token` cookie + system API key resolver (`apiAuth.ts`).
- **Timezone:** Standardized to US Time (UTC - 5) across all dates (`src/lib/timezone.ts`).
- **Departments:** Preservation, Residential Development (RD 6-stage pipeline), and Commercial.
- **Background Daemons:** Initialized in `src/instrumentation.ts` (Teams auto-sync every 60s, Teams recovery watcher every 15m, auto RTV 48h escalation).
