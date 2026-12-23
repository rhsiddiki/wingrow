# WinGrow (WinBDO) — Property Operations & Workflow Platform

WinGrow is an enterprise operations platform connecting field services, automated Microsoft Teams dispatching, VOIP telecommunications (Quo/OpenPhone), email automation (Gmail IMAP), and back-office invoicing across three core business departments:
1. **Preservation:** Property preservation, work order execution, inspections, lockouts, lawn maintenance, PPW job notes, and damage bidding.
2. **Residential Development (RD):** Residential renovations, home flips, new housing construction, permitting, and a 6-stage linear pipeline tracker.
3. **Commercial:** Commercial tenant buildouts, office improvements, and trade subcontracting.

---

## 📖 Master Architectural Knowledge Base
For complete architectural details, database schemas, API contracts, workflows, and developer guidelines:
👉 **[Read the Master Project Knowledge Base (PROJECT_KNOWLEDGE_BASE.md)](PROJECT_KNOWLEDGE_BASE.md)**

All AI agents (Cursor, Windsurf, Claude Code, Antigravity, Copilot) and human developers must follow the directives in `PROJECT_KNOWLEDGE_BASE.md`.

---

## 🚀 Getting Started

### Prerequisites
- Node.js (v20+ or v24+)
- npm

### 1. Installation
```bash
npm install
```

### 2. Environment Configuration
Check `.env.local` for required environment variables:
- `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`: Azure AD credentials for Microsoft Teams Graph API integration.
- `TEAMS_GROUP_CHAT_ID`, `TEAMS_GROUP_CHAT_NAME`: Target Microsoft Teams group chat.
- `JWT_SECRET`: Secret key for JWT session tokens.

### 3. Run the Development Server
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) with your browser.

### 4. Build for Production
```bash
npm run build
npm start
```

---

## 🏛️ Technology Stack Summary
- **Framework:** Next.js 15 (App Router, Turbopack, React 19, TypeScript 5.7)
- **Database:** SQLite (`winbdo.db`) via `better-sqlite3` in WAL mode with in-code runtime migrations (`src/lib/db.ts`).
- **Styling:** Vanilla CSS (`src/app/globals.css`) with custom CSS variables. **TailwindCSS is strictly prohibited.**
- **Authentication:** Custom JWT (`jose`) in HTTP-only cookies (`auth_token`) + Bcrypt (`bcryptjs`) + System API Keys.
- **Background Daemons:** Initialized via `src/instrumentation.ts` (Teams auto-sync every 60s, Teams recovery watcher every 15m, auto 48h RTV escalation).
- **Timezone:** Standardized to US Time (UTC - 5) via `src/lib/timezone.ts`.

---

## ⚡ Agent Instructions
When using AI agents or IDE assistants:
- Agent rules are documented in [`AGENTS.md`](AGENTS.md), [`CLAUDE.md`](CLAUDE.md), and [`.cursorrules`](.cursorrules).
- Any modifications to the schema, routes, or workflows must be documented in [`PROJECT_KNOWLEDGE_BASE.md`](PROJECT_KNOWLEDGE_BASE.md).
