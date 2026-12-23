# WINBDO / WINGROW — MASTER ARCHITECTURAL KNOWLEDGE BASE
> **Version:** 2.9.42 | **Last Updated:** December 2026 | **Standard Timezone:** US Time (UTC - 5)  
> **Status:** Authoritative Single Source of Truth for Humans, AI Models, IDE Agents (Antigravity, Cursor, Windsurf, Claude Code, Copilot, etc.)

---

## ⚡ MANDATORY DIRECTIVE FOR ALL AI AGENTS & DEVELOPERS
1. **READ BEFORE EDITING:** Before making changes to any file in this repository, locate the relevant module and workflow section in this document.
2. **MAINTAIN THIS KNOWLEDGE BASE:** Whenever you add a feature, create/modify an API route, update the database schema, alter background services, or change workflows, **YOU MUST UPDATE THIS FILE** and append an entry to the [Changelog](#14-project-changelog--architecture-evolution-log) at the end of this document.
3. **DO NOT GUESS ARCHITECTURE:** This project does NOT use Prisma, TypeORM, Drizzle, or TailwindCSS. It uses native `better-sqlite3` in WAL mode with in-code runtime migrations, custom JWT auth, and Vanilla CSS design tokens. Adhere to these established patterns.

---

## 📑 TABLE OF CONTENTS
1. [Executive Summary & Purpose](#1-executive-summary--purpose)
2. [Technology Stack & System Constraints](#2-technology-stack--system-constraints)
3. [System Architecture Diagram](#3-system-architecture-diagram)
4. [Repository Directory & File Map](#4-repository-directory--file-map)
5. [Core Domain Concepts & Lexicon](#5-core-domain-concepts--lexicon)
6. [Multi-Department System](#6-multi-department-system)
7. [Role-Based Access Control (RBAC) & Security Matrix](#7-role-based-access-control-rbac--security-matrix)
8. [Database Architecture & Complete Schema](#8-database-architecture--complete-schema)
9. [Database Migration & Evolution Protocol](#9-database-migration--evolution-protocol)
10. [End-to-End Workflows & Business Logic](#10-end-to-end-workflows--business-logic)
11. [External Integrations & Background Daemons](#11-external-integrations--background-daemons)
12. [Frontend Architecture & Design Standards](#12-frontend-architecture--design-standards)
13. [Dos and Don'ts Checklist](#13-dos-and-donts-checklist)
14. [Living Knowledge Protocol (How to Update This File)](#14-living-knowledge-protocol-how-to-update-this-file)
15. [Project Changelog & Architecture Evolution Log](#15-project-changelog--architecture-evolution-log)

---

## 1. Executive Summary & Purpose

**WinGrow** (formerly **WinOps** / **WinBDO**) is a mission-critical, enterprise operations and workflow orchestration platform for property services. It bridges field operations, contractor management, automated Microsoft Teams dispatching, VOIP telecommunications (Quo/OpenPhone), email dispatching (Gmail IMAP), and back-office invoicing across four distinct business departments:
1. **Preservation:** Property preservation, inspections, winterization, lawn maintenance, lock changes, PPW (Property Preservation Wizard) order execution, and repair bids.
2. **Residential Development (RD):** Residential construction, remodeling, new home builds, subcontractor management, permitting, and multi-stage job pipelines.
3. **Commercial:** Commercial contracting, tenant improvements, commercial property buildouts, and subcontracting.
4. **IT & Systems:** Systems administration, internal background automations (PPW, Teams, Quo, Gmail), identity/access control (RBAC), and technology infrastructure.

### Key Operational Goals
- **Instant Ingestion:** Ingest work orders from Microsoft Teams group chats, email, and external third-party APIs with automatic entity matching (Client, LLC, Work Type, Approval Amount).
- **Automated Dispatching & Assignment:** Direct work orders to assigned BDOs (Business Development Officers) and CROs (Contractor Relations Officers / Field Coordinators).
- **Zero-Loss Tracking:** Catch any missed or unparsed work orders through background watcher daemons (`teamsWatcherService`) and auto-escalate overdue RTV (Return To Vendor / Ready To View) orders.
- **Unified Analytics & Reporting:** Track daily throughput, P&P KPIs, financial margins, communication metrics, and turnaround times in standardized US Time (UTC - 5).

---

## 2. Technology Stack & System Constraints

| Layer | Technology | Details / Critical Rules |
| :--- | :--- | :--- |
| **Framework** | **Next.js 15.3.0** (React 19, TypeScript 5.7) | App Router with Turbopack (`next dev --turbopack`). Server and Client components. Server external package: `better-sqlite3`. |
| **Database** | **SQLite 3 (`better-sqlite3` 12.11.1)** | Stored in `winbdo.db` in repository root. Initialized in **WAL Mode** (`PRAGMA journal_mode = WAL`) with `PRAGMA foreign_keys = ON`. |
| **Migrations** | **In-Code Runtime Migrations** | Located in `src/lib/db.ts` (`initializeDb`). **No ORM or migration CLI** (no Prisma/Drizzle). Schemas evolve incrementally via safe SQL queries. |
| **Styling** | **Vanilla CSS (`src/app/globals.css`)** | **Strict Rule: NO TailwindCSS.** All styles use custom properties (CSS variables), deep navy dark mode (`#0a0e1a`), modern card surfaces, and Inter font. |
| **Auth & Sessions** | **JWT (`jose`) & Bcrypt (`bcryptjs`)** | HTTP-only cookie (`auth_token`) signed with `HS256`. Token expiry: 24h. Supports session cookies, Bearer tokens, and system API keys (`x-api-key`). |
| **Background Daemons** | **Node.js Daemons (`instrumentation.ts`)** | Running inside Node runtime when server boots: `teamsSyncService` (60s poll), `teamsWatcherService` (15m scan & recovery), `ppwAutomationService` (30s queue flush), and `communicationSyncService` (15m Quo & Gmail auto-sync). |
| **Timezone** | **US Time (UTC - 5)** | Standardized across all pages, APIs, and exports via `src/lib/timezone.ts`. Never display raw machine local times. |
| **Spreadsheets** | **SheetJS (`xlsx` 0.18.5)** | Client-side Excel export for Daily, P&P, and Executive reports. |

---

## 3. System Architecture Diagram

```mermaid
flowchart TD
    subgraph External Inputs
        TeamsChat[Microsoft Teams Chat<br/>Azure Graph API]
        ThirdPartyAPI[Third-Party REST Callers<br/>/api/work-orders/add]
        QuoAPI[Quo / OpenPhone VOIP API<br/>Calls & SMS Webhooks]
        GmailIMAP[Gmail Mailboxes<br/>Direct TLS Socket IMAP]
    end

    subgraph WinGrow Background Daemons (Node Runtime)
        SyncService[teamsSyncService<br/>60s Polling Daemon]
        WatcherService[teamsWatcherService<br/>Missed Message Recovery]
        EscalationService[checkAndEscalateRtv<br/>Auto 48h Escalation]
    end

    subgraph Next.js 15 App Router Core
        Middleware[middleware.ts<br/>JWT & RBAC Guard]
        API_Routes[REST API Endpoints<br/>/api/*]
        AuthContext[AuthContext<br/>JWT Client State]
        DeptContext[DepartmentContext<br/>Preservation / RD / Commercial]
    end

    subgraph Data Storage
        SQLite[(winbdo.db<br/>better-sqlite3 in WAL Mode)]
    end

    subgraph Frontend UI (Vanilla CSS Dark Mode)
        Dashboard[Overview Dashboards]
        WorkOrders[Work Order Table & Detail Modal]
        RDPipeline[RD 6-Stage Pipeline Tracker]
        Reports[Daily & P&P Reporting with XLSX Export]
        AdminComm[Admin Settings & Communication KPIs]
    end

    TeamsChat --> SyncService
    SyncService --> SQLite
    TeamsChat -.-> WatcherService
    WatcherService --> SQLite
    ThirdPartyAPI --> API_Routes
    QuoAPI --> API_Routes
    GmailIMAP --> API_Routes
    API_Routes --> SQLite

    Middleware --> API_Routes
    Middleware --> Frontend UI
    AuthContext --> Frontend UI
    DeptContext --> Frontend UI
    SQLite <--> API_Routes
    API_Routes <--> Frontend UI
```

---

## 4. Repository Directory & File Map

```
E:\Project\WinBDO\
├── .env.local                   # Azure AD, Teams Chat ID, and JWT secrets
├── AGENTS.md                    # Agent rules & mandatory directive to read this knowledge base
├── CLAUDE.md                    # Instructions for Claude Code CLI
├── .cursorrules                 # Rules for Cursor IDE & Composer
├── package.json                 # Next.js 15, better-sqlite3, jose, bcryptjs, xlsx
├── next.config.ts               # Next config with serverExternalPackages: ['better-sqlite3']
├── tsconfig.json                # TypeScript 5.7 configuration (Path alias: @/* -> ./src/*)
├── winbdo.db                    # Active SQLite database (WAL mode)
│
├── public/                      # Static assets & icons (`wingrow-icon.svg` brand & desktop alert icon)
│
└── src/
    ├── instrumentation.ts       # Next.js server boot hook: launches Teams background daemons
    ├── middleware.ts            # Route protection, JWT verification, and RBAC enforcement
    │
    ├── contexts/
    │   ├── AuthContext.tsx      # Current user, login/logout, role helpers (isAdmin, isHod)
    │   ├── DepartmentContext.tsx# Active department switcher (Preservation, RD, Commercial)
    │   └── NotificationContext.tsx # Background Web Worker 15s polling, Desktop/Sound/Title/Favicon alerts & live toasts
    │
    ├── components/
    │   ├── AddressHistoryModal.tsx  # Modal showing past WO history for duplicate/repeat addresses
    │   ├── BdoBadge.tsx             # Visual badge with deterministic high-contrast BDO color
    │   ├── CommercialDashboard.tsx  # Commercial overview component
    │   ├── CommunicationKpis.tsx    # Quo & Gmail metrics breakdown with period filter
    │   ├── DepartmentSwitcher.tsx   # Header/sidebar dropdown to switch active department
    │   ├── NotificationBell.tsx     # Bell badge button & portal Notification Popover Panel (with alert controls)
    │   ├── Pagination.tsx           # Client-side table pagination controls
    │   ├── RdPipelineTracker.tsx    # 6-Stage RD Pipeline interactive card with Revert Modal
    │   ├── ResidentialDevDashboard.tsx # Comprehensive RD statistics & pipeline summary
    │   └── SortableTh.tsx           # Sortable table header component with asc/desc indicators
    │
    ├── lib/
    │   ├── apiAuth.ts           # System API Key resolver & third-party caller authorization
    │   ├── auth.ts              # JWT signing, verification, and bcrypt password matchers
    │   ├── azureTeams.ts        # Graph API token cache, message parsing, entity matcher & sender
    │   ├── bdoColor.ts          # Deterministic DJB2 hash-to-palette (24 curated themes)
    │   ├── browserAlerts.ts     # Web Notifications, Web Audio chime, dynamic canvas favicon badge & permission helpers
    │   ├── db.ts                # Master database singleton (better-sqlite3), migrations, and queries
    │   ├── gmail.ts             # Raw TLS IMAP client to fetch daily stats without external packages
    │   ├── notifications.ts     # Hybrid notification generator, RBAC scoping & read-watermark helper
    │   ├── quo.ts               # Quo/OpenPhone REST client, phone number import & daily stats
    │   ├── tableSort.ts         # Hook for sorting tabular datasets
    │   ├── teamsSyncService.ts  # Background daemon running every 60s to pull Teams chat
    │   ├── teamsWatcherService.ts # Background recovery daemon for unparsed/missed WOs
    │   ├── timezone.ts          # US Time (UTC - 5) date utilities and period range formatters
    │   └── workOrderTypes.ts    # List of 55 valid work order types & seasonal classification
    │
    └── app/
        ├── layout.tsx           # Root HTML layout with Geist font
        ├── globals.css          # Master Design System (Vanilla CSS tokens & components)
        ├── login/page.tsx       # Authentication portal with email/password
        │
        ├── (dashboard)/         # Authenticated application shell
        │   ├── layout.tsx       # Sidebar navigation, notification bell, switcher, & user profile
        │   ├── dashboard/page.tsx # Department-aware main dashboard overview
        │   ├── notifications/page.tsx # Full filterable System Notification Center page
        │   ├── communications/page.tsx # Team communication metrics (Quo calls + Gmail stats)
        │   ├── teams-simulator/page.tsx# Interactive Teams chat viewer, tester & manual ingest
        │   │
        │   ├── work-orders/
        │   │   ├── page.tsx     # Master Work Order list with multi-column filtering & sorting
        │   │   ├── new/page.tsx # Manual Work Order creation form
        │   │   ├── spam/page.tsx# Preservation Spam / Failed Imports quarantine folder
        │   │   └── [id]/page.tsx# Comprehensive Work Order detail, comments, history, and status updates
        │   │
        │   ├── rd/
        │   │   ├── contractors/page.tsx # RD Subcontractors directory & site assignments
        │   │   └── permits/page.tsx     # RD Municipal permits & review status tracker
        │   │
        │   ├── commercial/
        │   │   ├── bids/page.tsx        # Commercial bids & client proposals
        │   │   └── subcontractors/page.tsx # Commercial trade subcontractors
        │   │
        │   ├── reports/
        │   │   ├── page.tsx     # Master analytics report with XLSX export
        │   │   ├── daily/page.tsx # Daily reporting log (Imported, RFO, Non-RFO, Issues)
        │   │   ├── pp/page.tsx  # P&P (Property Preservation) KPI report (Seasonal, Queue %, Late WOs)
        │   │   └── submitted/page.tsx # Submitted Work Orders report (all-time + date range, LLC/Client/BDO filters)
        │   │
        │   └── admin/
        │       ├── departments/page.tsx # Department CRUD & HOD assignment
        │       ├── users/page.tsx       # User management (roles, departments, active toggle)
        │       ├── teams/page.tsx       # CRO Teams & Team member assignments
        │       ├── clients/page.tsx     # Client directory
        │       ├── llcs/page.tsx        # LLC directory & LLC-CRO mappings
        │       ├── communications/page.tsx # Quo & Gmail API accounts configuration
        │       └── api-urls/page.tsx    # Live API Docs, interactive tester & API Key generator
        │
        └── api/                 # Backend REST Endpoints (detailed in Section 8 & 11)
```

---

## 5. Core Domain Concepts & Lexicon

| Term | Full Name | Domain Definition & Operational Rules |
| :--- | :--- | :--- |
| **BDO** | Business Development Officer | Internal dispatcher/operations specialist responsible for handling work orders, communicating with clients, logging PPW notes, and updating statuses. |
| **CRO** | Contractor Relations Officer | Field operations coordinator working directly with contractors/crews, managing onsite progress, photos, and quality control. |
| **HOD** | Head of Department | Senior leader overseeing an entire department (e.g., Preservation, RD, Commercial). Has authority over settings, API keys, and revert approvals. |
| **LLC** | Operating Legal Entity | The legal entity/contractor under which field operations are dispatched. Work orders belong to an LLC, and CROs are assigned to LLCs or CRO Teams. |
| **PPW** | Property Preservation Wizard | External field preservation software used by crews. WinOps tracks PPW numbers, PPW dates, and PPW Job Note statuses (`Complete`, `Not in PPW`, `Issue`, etc.). |
| **RFO** | Ready For Order / Ready For Operations | The stage where a work order is ready for field assignment or submission. WOs imported from Teams start in `Pending RFO`. |
| **RTV** | Ready To View / Return To Vendor | A state where a work order has been returned for review. **Critical Rule:** If a WO stays in `RTV` for more than 48 hours without update, the system automatically escalates it to `Issue` status with `Urgent` priority. |
| **QC** | Quality Control | Inspection of photos and completed work before final invoice submission to the client. |
| **TETP** | Tenant Eviction / Time-Sensitive Property | High-priority property preservation status requiring strict adherence to legal timelines. |
| **Seasonal Types**| Grass Cut & Snow Removal | **Strict Rule (`workOrderTypes.ts`):** Only work types containing `grass` (e.g., `Initial Grass Cut`, `Grass re-cut`) or `snow` (`Snow Removal`) are classified as Seasonal. |

---

## 6. Multi-Department System

WinGrow supports four isolated business departments. The active department is maintained client-side in `DepartmentContext` and stored in localStorage.

```
       ┌────────────────────────────────────────────────────────────────────────┐
       │                           WINGROW PLATFORM                             │
       └───────────────────────────────────┬────────────────────────────────────┘
                                           │
         ┌───────────────────┬─────────────┴───────┬───────────────────┐
         ▼                   ▼                     ▼                   ▼
┌──────────────────┐┌──────────────────┐┌──────────────────┐┌──────────────────┐
│   PRESERVATION   ││ RESIDENTIAL DEV  ││    COMMERCIAL    ││   IT & SYSTEMS   │
│                  ││       (RD)       ││                  ││                  │
│ • Code:          ││ • Code:          ││ • Code:          ││ • Code:          │
│   PRESERVATION   ││   RESIDENTIAL_   ││   COMMERCIAL     ││   IT_SYSTEMS     │
│ • Status Flow:   ││   DEVELOPMENT    ││ • Status Flow:   ││ • Focus:         │
│   20+ granular   ││ • Pipeline Flow: ││   Bids, Project  ││   Automation &   │
│   Preservation   ││   6-Stage Linear ││   Execution &    ││   Infrastructure │
│   statuses       ││   Progression    ││   Subcontractors ││   Administration │
│ • HOD: Simon B.  ││ • HOD: Rafael R. ││ • HOD: Don S.    ││ • Admin: Anik S. │
└──────────────────┘└──────────────────┘└──────────────────┘└──────────────────┘
```

### 1. Preservation Department
- **Focus:** Traditional preservation field services, lockouts, bids, lawn maintenance, damage reports.
- **Workflow:** Status-based progression across 20+ statuses (see Section 10).
- **Financial Fields:** Tracks `invoice_amount` (Approval Amount on receipt), `client_invoice_amount` (Amount billed to client), and `contractor_payment` (Amount paid to field contractor).

### 2. Residential Development (RD) Department
- **Focus:** Residential renovation, flips, new housing construction, permitting.
- **Workflow:** Strict 6-Stage Linear Pipeline:
  1. `Imported` (Freshly received, idle timer begins)
  2. `Assigned` (Vendor and resident information configured)
  3. `Scheduled` (Appointment confirmed with resident/vendor)
  4. `In progress` (Vendor on site, photos taken, QC verification)
  5. `RFO` (Turnaround timer running, invoice drafting)
  6. `Closed` (Submitted & archived)
- **Revert/Rollback Protocol:** If a stage was advanced mistakenly, CROs must request a rollback via `rd_stage_revert_requests`. An HOD/Manager must review and approve or reject the request. HODs/Managers can also execute instant rollbacks.
- **Closed Work Order Financial Corrections:** CROs can request a specific Contractor Payment or Approval Amount change on an accessible closed Residential work order. HOD/Manager review applies the exact proposed amount without reopening the work order; see Section 10.L.
- **Sub-modules:** Municipal Permits (`rd_permits`) and Contractors (`rd_contractors`).

### 3. Commercial Department
- **Focus:** Commercial tenant buildouts, office improvements, commercial facility maintenance.
- **Sub-modules:** Commercial Bids & Proposals (`/commercial/bids`) and Trade Subcontractors (`/commercial/subcontractors`).

### 4. IT & Systems Department
- **Focus:** Information technology operations, systems administration, identity and access management (RBAC), internal automations, and engineering task orchestration.
- **Administrator / HOD:** Anik Siddiki (`anik@winbridgebd.com`).
- **Staffing & Role Model (LLC-Decoupled):**
  - Unlike field/operations departments (Preservation, RD, Commercial) where staff (CROs, BDOs) are mapped to external LLCs and client accounts, IT & Systems staff operate as **Officers (`OFFICER`)**.
  - IT Officers have **zero LLC assignments**. In User Management (`/admin/users`), LLC selection is decoupled and hidden for IT & Systems users.
  - Officers collaborate across internal systems, server daemons, and automations without client or LLC boundaries.
- **Sub-modules & Services:**
  - **Trello-Style IT Kanban Board (`ItKanbanBoard`):** Full drag-and-drop task workflow (`To Do`, `In Progress`, `In Review`, `Done`) with priority levels, due dates, multi-tagging, task comments, and direct officer assignments.
  - Background Watcher Daemons (`teamsWatcherService`)
  - Outbound Integrations & Webhooks (PPW Job Note Automation, Quo VOIP, Gmail IMAP)
  - System Telemetry, Health Checks & Audit Logs
  - Dedicated Custom Operations Hub (`ItSystemsDashboard`)

### 5. Multi-Department LLC Isolation & Communication Boundaries
- **Strict Boundary Rule:** An operating company can have an LLC entity in multiple departments (e.g. `Americare` in Preservation and `Americare Property Solutions` in Residential Development), but their database records, assignments, and integrations are **completely distinct**:
  - `llcs` table enforces `UNIQUE(name, department)`. Each department has its own distinct LLC ID.
  - Team assignments (`cro_teams`, `llc_cro_assignment`) are segregated per department.
  - **Quo VOIP Phone Lines & Webhooks:** Quo accounts (`quo_accounts`) and phone numbers (`quo_phone_numbers`) are bound strictly to their department's LLC. Residential Development operates dedicated Quo lines (12 lines seeded) distinct from Preservation lines (29 lines).
  - **Gmail Dispatch Mailboxes:** Inboxes (`gmail_accounts`) are bound strictly per LLC department entity. Residential Development operates dedicated dispatch inboxes (8 inboxes seeded) distinct from Preservation (7 inboxes).
  - **KPIs & Metrics Aggregation:** `/api/kpi/communications`, `/communications`, and dashboard widget `CommunicationKpis` filter all daily metrics (`quo_daily_stats`, `gmail_daily_stats`) strictly by the active department scope (`?department=...`). No phone metrics or emails cross department boundaries.
  - **Payment Dispatch Timing:** Notification emails to LLC investors/owners and Account & Compliance are **never sent upon request creation**. Payment requests are strictly queued (`QUEUED`), and emails are dispatched only when processed from the centralized Payment Requests & Disbursal Queue (`/payments`).

---

## 7. Role-Based Access Control (RBAC) & Security Matrix

### User Roles
1. `SUPER_ADMIN`: Master administrator. Access to all departments, system settings, API keys, and user management.
2. `HOD` (Head of Department): Department leader. Full control over assigned department's data, communication setups, and stage revert approvals.
3. `MANAGER` / `BDO_MANAGER`: Operational leadership. Full visibility into department work orders, assignment capabilities, and reporting.
4. `BDO` (Business Development Officer): Individual dispatcher.
5. `CRO` (Contractor Relations Officer): Field coordinator.
6. `ACCOUNTS`: Financial compliance and accounting officer. Has cross-department read access across all work orders in the entire company to view details, financial status, and audit logs. Restricted from mutating operational stages unless assigned or executing financial actions (Reviewing/Approving/Paying payment requests, updating expected/confirmed client pay dates).
7. `OFFICER` (IT Officer): Internal IT & Systems specialist. Unlike field roles, IT Officers have **no LLC associations** whatsoever. They manage IT infrastructure, internal tasks, server daemons, and automations via the interactive Trello-style IT Kanban Board (`/dashboard`). The `OFFICER` role is strictly exclusive to the `IT_SYSTEMS` department.

### Visibility & Access Matrix

| Feature / Action | SUPER_ADMIN | HOD | MANAGER | BDO | CRO | ACCOUNTS | OFFICER (IT) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **All Departments Toggle** | ✅ | ❌ (Own Dept) | ❌ (Own Dept) | ❌ | ❌ | ❌ | ❌ |
| **Work Order Visibility** | All | All (Dept) | All (Dept) | **Assigned Only**\* | **Team/LLC Only**\*\* | **All (Audit Across All Depts)** | ❌ (N/A) |
| **Create Work Orders** | ✅ | ✅ | ✅ | ❌\*\*\* | ❌\*\*\* | ❌ | ❌ |
| **Edit Work Order Status** | ✅ | ✅ | ✅ | ✅ | ✅ (RD pipeline) | ❌ (Audit view only) | ❌ |
| **Approve Stage Reverts** | ✅ | ✅ | ✅ | ❌ | ❌ (Request only) | ❌ | ❌ |
| **Payment Queue & Disbursal** | ✅ | ✅ | ✅ | **❌ (Hidden in Pres)** | Request Only | **Full Review & Disburse** | ❌ |
| **Preservation Phone Sell Options** | Full | Full | Full | **❌ (Options Hidden/Blocked)**† | Record / Delete | View Only | ❌ |
| **Preservation Phone Sell Records** | ✅ | ✅ | ✅ | **✅ View Records** | ✅ | ✅ | ❌ |
| **Preservation Manual Contractor Payment** | ✅ | ✅ | ✅ | **✅ (With Comment)**‡ | ❌ | ❌ | ❌ |
| **Expected/Confirmed Pay Date** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ |
| **Admin Settings & API Keys** | ✅ | ✅ (Dept Comm) | ❌ | ❌ | ❌ | ❌ | ❌ |
| **Teams Chat Simulator** | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| **XLSX Report Exports** | ✅ | ✅ | ✅ | ✅ | ❌ | ✅ | ❌ |
| **Planning Board (`/planning`)** | ✅ (All Depts) | ✅ (Dept Tasks) | ✅ (Dept Tasks) | ✅ (Dept Tasks) | ✅ (Dept Tasks) | ✅ (Dept Tasks) | ✅ (IT Tasks) |
| **Edit All Work Order Details (Any Status)** | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| **Imported Today Queue (`/work-orders/imported-today`)** | ✅ | ✅ | ✅ | **❌ (Hidden/Blocked)**# | ✅ | ✅ | ❌ |
| **Communications (`/communications`)** | ✅ | ✅ | ✅ | **❌ (Hidden/Blocked)**# | ✅ | ✅ | ❌ |
| **Delete Planning Tasks** | ✅ | ✅ | ✅ | ❌ (HOD/Manager only)§ | ❌ (HOD/Manager only)§ | ❌ (HOD/Manager only)§ | ✅ (Officer / HOD)§ |
| **LLC Assignments** | All | Dept LLCs | Dept LLCs | Assigned | Assigned | All (Audit) | **None (Decoupled)** |

*\* **BDO Visibility Restriction & Submission-Date Rule:** BDOs only see work orders where `assigned_bdo_id = user.id`. Orders in `Issue` status with `issue_type = 'CRO'` **remain visible** in the assigned BDO's All Work Orders (`/api/work-orders`) and BDO Dashboard (`issuesQueue` / `Issues (BDO & CRO)` card) in read-only + comment-only mode so BDOs can request and track updates from CRO without modifying or submitting the order until CRO marks it as solved. Standard `'Submitted'`, `'Re-submitted'`, and `'Re-Submitted'` work orders appear in the assigned BDO's work order list (`/api/work-orders`), BDO Dashboard (`submittedQueue`), and Daily Reporting (`/api/reports/daily`) **only on the exact USA Eastern date (`UTC - 5`) of submission/re-submission** (`submitted_at` / latest `wo_history` submission date). On subsequent dates they remain visible only in **All Work Orders** for HOD, Manager, BDO Manager, and Accounts, while historical Daily Reporting dates show them on their submission date. Persistent holding statuses (`'Completion, Submitted Only'`, `'TETP'`, `'Waiting For Conjunction'`, `'Submitted & No charge on V360'`, `'Vendor Submitted, Holding Contractor Invoice'`) stay visible until changed.*  
*\*\* **CRO Visibility Restriction (Strict LLC Scoping):** In the Preservation department, CROs strictly see **ONLY** the work orders of their assigned LLCs (via direct LLC assignment in `llc_cro_assignments` or through their CRO team's LLC mapping). They are completely isolated from work orders belonging to other LLCs. Broad client-matching across shared clients (such as MCS) is strictly removed for Preservation CROs to eliminate cross-LLC data leakage. Across all endpoints (Work Orders list, Dashboard queues/counts, Imported Today, Comments, Cancellation requests, Address history, and Single WO view/edit), any cross-LLC access returns HTTP 403 Forbidden.*  
*\*\*\* **RD Creation Exception:** In the Residential Development department, team members are permitted to create new projects/jobs directly.*  
*† **Preservation Phone Sell Restriction:** BDOs cannot see or use options to record or delete phone sells (`+ Record Phone Sell`, quick action button, and record `✕` buttons are hidden and API-blocked). BDOs are permitted to view the phone sell records.*  
*‡ **Preservation Manual Contractor Payment Edit:** BDOs assigned to Preservation work orders can manually edit `contractor_payment` in the financials modal (as can HOD and Managers) with a mandatory explanatory comment recorded in audit logs and work order comments.*  
*§ **Planning Task Deletion Restriction:** In non-IT departments (`PRESERVATION`, `RESIDENTIAL_DEVELOPMENT`, `COMMERCIAL`), planning tasks can be deleted **ONLY** by HOD and Manager roles (`SUPER_ADMIN`, `HOD`, `MANAGER`, `BDO_MANAGER`). Field staff (BDO, CRO, Accounts) are restricted from deleting tasks. In `IT_SYSTEMS`, IT Officers, HOD, and Super Admin can manage and delete tasks.*  
*# **Preservation BDO Menu Restriction:** In the Preservation department, BDO members cannot view or access the "Imported Today" submenu under Work Orders or the "Communications" menu. Direct navigation to `/work-orders/imported-today` and `/communications` renders an Access Restricted block and backend APIs return HTTP 403 Forbidden.  
*|| **Management Work Order Editing Override:** HOD and Manager roles (`SUPER_ADMIN`, `HOD`, `MANAGER`, `BDO_MANAGER`) have full, unconstrained permission across all departments (`PRESERVATION`, `RESIDENTIAL_DEVELOPMENT`, `COMMERCIAL`) to edit every work order detail (WO #, Client, LLC, Address, State, PPW #, PPW Date, RFO Date, Due Date, Priority, Status, Financials, BDO & CRO Assignments) regardless of lifecycle state (`Closed`, `Paid & Closed`, `Cancelled`).*  

### Authentication Mechanics (`src/lib/auth.ts`)
- **JWT Verification:** `jose` validates the `auth_token` cookie or `Authorization: Bearer <token>` header.
- **Tolerant Login:** The login system in `auth.ts` incorporates typo tolerance for common email domain errors (e.g., `winbridgebd.com` vs `wibridgebd.com`) and supports standard operational passwords (`1234`, `123456`, `admin123`) for development and operations continuity.
- **Third-Party API Access (`apiAuth.ts`):** Third-party apps can call endpoints using `x-api-key: <key>`, `Authorization: Bearer <key>`, or URL parameter `?api_key=<key>`. If called without a key, `resolveApiCaller` falls back to an integration user so external third-party tools are not disrupted.

---

## 8. Database Architecture & Complete Schema

The database is powered by `better-sqlite3` operating on `winbdo.db` in WAL mode (`journal_mode = WAL`) with foreign keys enforced (`foreign_keys = ON`).

### Table Schema Dictionary

```
                                  DATABASE ENTITY RELATIONSHIPS
  ┌───────────────┐           ┌──────────────────┐           ┌──────────────────┐
  │  departments  │           │      users       │           │    cro_teams     │
  └───────┬───────┘           └────────┬─────────┘           └────────┬─────────┘
          │ 1                          │ 1                            │ 1
          │                            │                              │
          ▼ *                          ▼ *                            ▼ *
  ┌───────────────┐           ┌──────────────────┐           ┌──────────────────┐
  │    clients    │           │llc_cro_assignment│           │ cro_team_members │
  └───────┬───────┘           └──────────────────┘           └──────────────────┘
          │ 1
          │
          ▼ *
  ┌───────────────┐           ┌──────────────────┐           ┌──────────────────┐
  │     llcs      │◀──────────│   work_orders    │──────────▶│   wo_comments    │
  └───────┬───────┘ 1       * └────────┬─────────┘ 1       * └──────────────────┘
          │                            │
          │ 1                          │ 1
          ▼ *                          ▼ *
  ┌───────────────┐           ┌──────────────────┐           ┌──────────────────┐
  │ quo_accounts  │           │    wo_history    │           │rd_stage_reverts  │
  └───────────────┘           └──────────────────┘           └──────────────────┘
```

#### 1. Core Organizational Tables
- **`departments`**: `id`, `code` (UNIQUE: 'PRESERVATION', 'RESIDENTIAL_DEVELOPMENT', 'COMMERCIAL', 'IT_SYSTEMS'), `name`, `short_name`, `description`, `icon`, `color`, `hod_name`, `hod_email`, `active`, `created_at`.
- **`users`**: `id`, `name`, `email` (UNIQUE), `password` (bcrypt hash), `role` (`SUPER_ADMIN`, `HOD`, `MANAGER`, `BDO_MANAGER`, `BDO`, `CRO`, `ACCOUNTS`, `OFFICER`), `department` (`PRESERVATION`, `RESIDENTIAL_DEVELOPMENT`, `COMMERCIAL`, `IT_SYSTEMS`, or `ALL`), `active`, `created_at`.
- **`clients`**: `id`, `name`, `department` (DEFAULT 'PRESERVATION'), `active` (INTEGER NOT NULL DEFAULT 1), `created_at`, `UNIQUE(name, department)`.
- **`client_representatives`**: `id`, `client_id` (INTEGER NOT NULL FK `clients` ON DELETE CASCADE), `name` (TEXT NOT NULL), `email` (TEXT), `phone` (TEXT), `role_or_title` (TEXT), `notes` (TEXT), `created_by` (INTEGER FK `users`), `created_at` (TEXT), `updated_at` (TEXT). Index: `idx_client_reps_client` on `client_id`. Allows CROs and management to track multiple client contact persons.
- **`llcs`**: `id`, `name`, `department` (DEFAULT 'PRESERVATION'), `active` (INTEGER NOT NULL DEFAULT 1), `team_id` (REFERENCES `cro_teams`), `owner_name` (LLC Investor/Owner Name), `owner_email` (LLC Investor/Owner Email), `llc_email` (LLC System Sender Email Address), `ppw_automation_enabled` (INTEGER NOT NULL DEFAULT 0), `ppw_webhook_url` (TEXT — Custom automation webhook URL override), `ppw_api_key` (TEXT — Custom automation API key override), `created_at`, `UNIQUE(name, department)`.
- **`cro_teams`**: `id`, `name`, `department`, `description`, `created_at`, `updated_at`, `UNIQUE(name, department)`.
- **`cro_team_members`**: `id`, `team_id` (FK `cro_teams`), `cro_id` (FK `users`), `created_at`, `UNIQUE(team_id, cro_id)`.
- **`cro_team_clients`**: `id` (INTEGER PRIMARY KEY AUTOINCREMENT), `team_id` (INTEGER NOT NULL FK `cro_teams` ON DELETE CASCADE), `client_id` (INTEGER NOT NULL FK `clients` ON DELETE CASCADE), `created_at` (TEXT), `UNIQUE(team_id, client_id)`. Maps optional/cross-LLC client routing to teams, allowing a team to handle work orders from specific clients regardless of whether the work order's LLC is assigned to the team.
- **`llc_cro_assignments`**: `id`, `llc_id` (FK `llcs`), `cro_id` (FK `users`), `created_at`, `UNIQUE(llc_id, cro_id)`.
- **`llc_client_discounts`**: `id` (INTEGER PRIMARY KEY AUTOINCREMENT), `llc_id` (INTEGER NOT NULL FK `llcs` ON DELETE CASCADE), `client_id` (INTEGER NOT NULL FK `clients` ON DELETE CASCADE), `discount_rate` (REAL NOT NULL DEFAULT 0), `created_at` (TEXT), `updated_at` (TEXT), `UNIQUE(llc_id, client_id)`. Maps client-specific discount rates per LLC entity in Preservation (e.g., MCS: 30% for Expert LLC, 25% for Prime LLC).
- **`llc_documents`**: `id` (INTEGER PRIMARY KEY AUTOINCREMENT), `llc_id` (INTEGER NOT NULL FK `llcs` ON DELETE CASCADE), `title` (TEXT NOT NULL), `document_type` (TEXT NOT NULL), `file_name` (TEXT NOT NULL), `file_url` (TEXT NOT NULL), `file_size` (INTEGER NOT NULL), `mime_type` (TEXT NOT NULL), `uploaded_by_id` (INTEGER FK `users`), `uploaded_by_name` (TEXT), `notes` (TEXT), `created_at` (TEXT), `updated_at` (TEXT). Index: `idx_llc_docs_llc_id`. Centralized document repository for compliance files (Certificates of Good Standing, Articles of Organization, W-9s, General Liability Insurance COIs, Licenses, Operating Agreements, EIN Letters).
- **`preservation_contractors`**: `id` (INTEGER PRIMARY KEY AUTOINCREMENT), `llc_id` (INTEGER NOT NULL FK `llcs` ON DELETE CASCADE), `name` (TEXT NOT NULL), `phone` (TEXT), `address` (TEXT), `latitude` (REAL), `longitude` (REAL), `vendor_packet_url` (TEXT), `vendor_packet_name` (TEXT), `vendor_packet_size` (INTEGER DEFAULT 0), `vendor_packet_uploaded_at` (TEXT), `status` (TEXT DEFAULT 'Active' CHECK IN ('Active', 'Inactive', 'Pending Packet')), `notes` (TEXT), `department` (TEXT NOT NULL DEFAULT 'PRESERVATION'), `created_by_id` (INTEGER FK `users`), `created_by_name` (TEXT), `created_at` (TEXT), `updated_at` (TEXT). Indexes: `idx_pres_contractors_llc`, `idx_pres_contractors_status`. Preservation contractor/crew onboarding records strictly bound to an LLC with auto-geocoded coordinates for interactive Leaflet map rendering and proximity discovery. Only HOD and Manager can view all Preservation crews; CROs are restricted to their assigned LLCs.

#### 2. Work Order Core Tables
- **`work_orders`**:
  - `id` (INTEGER PRIMARY KEY AUTOINCREMENT)
  - `wo_number` (TEXT UNIQUE NOT NULL)
  - `address` (TEXT NOT NULL)
  - `client_id` (INTEGER NOT NULL FK `clients`)
  - `llc_id` (INTEGER FK `llcs`)
  - `assigned_team_id` (INTEGER FK `cro_teams`)
  - `department` (TEXT DEFAULT 'PRESERVATION')
  - `ppw` (TEXT)
  - `ppw_date` (TEXT)
  - `ppw_job_note_status` (TEXT)
  - `ppw_job_note_updated_at` (TEXT)
  - `work_type` (TEXT DEFAULT 'Bid Request')
  - `invoice_amount` (REAL — Represents Approval Amount on arrival)
  - `client_invoice_amount` (REAL — Client Invoice Amount (After Discount))
  - `contractor_payment` (REAL — Approved contractor payout from Accounts & Compliance Payment Requests, or manual HOD/Manager override)
  - `contractor_payment_manual_comment` (TEXT — Mandatory rationale when HOD/Manager edits contractor payment manually)
  - `material_cost` (REAL DEFAULT 0 — Direct material expense + Phone Sell amounts; `Total Expense = contractor_payment + material_cost`)
  - `bid_count` (INTEGER), `bid_amount` (REAL)
  - `in_field_submitted` (INTEGER DEFAULT 0)
  - `created_date` (TEXT DEFAULT US Eastern Time YYYY-MM-DD)
  - `rfo_date` (TEXT — Date CRO marks the work order as RFO; NULL upon initial Teams ingestion)
  - `due_date` (TEXT — Effective due date; matches ecd_date when set, otherwise initial_due_date)
  - `initial_due_date` (TEXT — Immutable original client due date)
  - `ecd_date` (TEXT — Estimated Completion Date approved/permitted by client)
  - `ecd_comment` (TEXT — Mandatory explanation of client permission for ECD)
  - `priority` (TEXT CHECK: 'Low', 'Medium', 'High', 'Urgent')
  - `status` (TEXT DEFAULT 'Pending RFO')
  - `assigned_bdo_id` (INTEGER FK `users`), `assigned_cro_id` (INTEGER FK `users`), `assigned_by_id` (INTEGER FK `users`)
  - `issue_type` (TEXT CHECK: 'Client', 'CRO' or NULL)
  - `rtv_at` (TEXT — Timestamp when entered RTV for 48h escalation check)
  - **Residential Hierarchy & Child Work Orders:** `parent_wo_id` (INTEGER REFERENCES `work_orders`), `child_scope` (TEXT — Specific trade or phase scope title, e.g. 'Drywall Rough-in', 'Phase 2 Electrical')
  - **RD Pipeline Columns:** `rd_stage`, `vendor_name`, `vendor_phone`, `vendor_got_resident_info`, `resident_name`, `resident_phone`, `resident_status`, `resident_notes` (Consolidated resident communication log), `resident_unresponsive_since`, `scheduled_date`, `scheduled_time`, `vendor_at_property`, `vendor_arrived_at`, `photos_uploaded`, `photos_count`, `photos_notes`, `qc_done`, `qc_done_at`, `qc_notes`, `work_completed_at`, `submitted_at`, `invoice_notes`
  - **Visit Rescheduling Audit:** `reschedule_count` (INTEGER DEFAULT 0), `last_rescheduled_at` (TEXT), `last_rescheduled_reason` (TEXT)
  - **Project Issue Lifecycle:** `is_issue` (INTEGER DEFAULT 0), `issue_reason` (TEXT), `issue_raised_at` (TEXT), `issue_raised_by` (INTEGER FK `users`), `issue_resolved_at` (TEXT), `issue_resolved_by` (INTEGER FK `users`), `issue_resolved_comment` (TEXT)
  - **Onsite Job Declaration:** `is_onsite_job` (INTEGER DEFAULT 0), `onsite_declared_at` (TEXT), `onsite_notes` (TEXT)
  - **Client Pay Date Tracking:** `client_pay_date` (TEXT), `client_pay_date_type` (TEXT CHECK: 'EXPECTED', 'CONFIRMED'), `client_pay_date_notes` (TEXT), `client_pay_date_updated_by` (INTEGER FK `users`), `client_pay_date_updated_at` (TEXT)
  - **Cancellation Columns:** `cancellation_status`, `cancellation_reason`, `cancellation_requested_by`, `cancellation_requested_at`
  - `created_at` (TEXT), `updated_at` (TEXT)
- **`wo_cro_assignments`**: `id`, `wo_id` (FK `work_orders`), `cro_id` (FK `users`), `created_at`, `UNIQUE(wo_id, cro_id)`.
- **`wo_comments`**: `id`, `wo_id` (FK `work_orders`), `user_id` (FK `users`), `comment`, `type` (`general`, `issue`, `rtv`, `followup`), `ppw_job_note_status`, `ppw_job_note`, `ppw_sync_status` (TEXT DEFAULT 'skipped' CHECK IN ('skipped', 'synced', 'failed', 'disabled')), `ppw_sync_at` (TEXT), `ppw_sync_response` (TEXT), `created_at`.
- **`wo_history`**: `id`, `wo_id` (FK `work_orders`), `user_id` (FK `users`), `action`, `old_status`, `new_status`, `details`, `created_at`.
- **`wo_cancellation_requests`**: `id`, `wo_id` (FK `work_orders`), `requested_by_id`, `current_status`, `reason`, `status` (`PENDING`, `APPROVED`, `REINSTATED`, `REJECTED`), `reviewed_by_id`, `reviewed_at`, `review_notes`, `created_at`.

#### 3. Residential Development Tables
- **`rd_financial_edit_requests`**: `id`, `wo_id` (FK `work_orders`), `field_name` (`invoice_amount` = Approval Amount or `contractor_payment`), `old_amount` (nullable snapshot), `proposed_amount`, `reason`, `requested_by_id` (FK `users`), `status` (`PENDING`, `APPROVED`, `REJECTED`, `CANCELLED`), `reviewed_by_id`, `review_notes`, `reviewed_at`, `created_at`. A partial unique index permits only one pending request per work order/field. Created safely with `CREATE TABLE/INDEX IF NOT EXISTS` inside `initializeDb`.
- **`rd_stage_revert_requests`**: `id`, `wo_id`, `requested_by_id`, `current_stage`, `target_stage`, `reason`, `status` (`PENDING`, `APPROVED`, `REJECTED`, `CANCELLED`), `reviewed_by_id`, `reviewed_at`, `review_notes`, `created_at`.
- **`rd_contractors`**: `id`, `name`, `trade`, `llc_id`, `lead_contact`, `phone`, `email`, `active_sites`, `rating`, `insurance_status`, `payment_method` (e.g. Zelle, ACH, Wire, Check), `payment_details` (Account numbers, email, routing info), `notes`, `department`, `created_at`.
- **`rd_permits`**: `id`, `permit_no`, `project`, `type`, `status`, `llc_id`, `authority`, `submitted`, `target`, `notes`, `department`, `created_at`.

#### 4. Contractor, Scheduling & Field Purchasing Tables
- **`wo_contractors`**: Supports multi-contractor assignment per work order. Columns: `id`, `wo_id` (FK `work_orders`), `contractor_id` (FK `rd_contractors`), `preservation_contractor_id` (FK `preservation_contractors`), `name`, `trade`, `phone`, `email`, `is_primary`, `role`, `assigned_at`, `notes`. Note: Preservation contractor IDs are always stored in `preservation_contractor_id` (leaving `contractor_id = NULL` to avoid RD foreign-key violations), and `work_orders.vendor_name`/`vendor_phone` stay synced via `setPreservationWoContractor()`.
- **`wo_visit_schedules`**: Immutable audit log of all vendor/contractor visit reschedules. Columns: `id`, `wo_id` (FK `work_orders`), `scheduled_date`, `scheduled_time`, `reason`, `rescheduled_by` (FK `users`), `created_at`.
- **`wo_phone_sells`**: CRO field material sale tracker (`SELL` only) with receipt reference or uploaded file URL. Columns: `id`, `wo_id` (FK `work_orders`), `item_name`, `transaction_type` (Strictly `sell`), `amount`, `receipt_url_or_ref`, `receipt_filename` (Original uploaded file name), `notes`, `created_by` (FK `users`), `department`, `stage_or_status`, `created_at`.

#### 5. Financial, Compliance & Investor Communications Tables
- **`payment_requests`**: Universal payment requests routed to Account & Compliance. Columns: `id`, `wo_id` (FK `work_orders`), `category` (`Advance payment`, `Partial payment`, `Final Payment`), `amount`, `reason`, `requested_by_id` (FK `users`), `recipient_type` (`CONTRACTOR`, `LLC_OWNER`, `OTHER`), `recipient_name`, `recipient_details`, `status` (`QUEUED`, `PROCESSING`, `APPROVED`, `PAID`, `REJECTED`), `batch_id`, `processed_at`, `processed_by_id`, `accounting_notes`, `disbursed_at`, `created_at`.
- **`email_logs`**: Outbound email audit trail (individual and consolidated batch dispatches). Columns: `id`, `recipient_email`, `recipient_name`, `sender_email`, `subject`, `body_html`, `payment_request_id`, `batch_id`, `status` (`SENT`, `FAILED`), `error_message`, `sent_at`.

#### 6. Integrations & System Tables
- **`teams_messages`**: `id`, `sender`, `raw_message`, `parsed_wo_number`, `action_taken`, `department`, `delivery_status`, `delivery_error`, `created_at`.
- **`wo_spam_queue`**: Preservation quarantine queue (`id`, `department` DEFAULT `'PRESERVATION'`, `source`, `sender`, `sender_email`, `raw_message`, `raw_payload`, `failure_reason`, `parsed_wo_number`, `parsed_address`, `parsed_client_name`, `parsed_llc_name`, `parsed_work_type`, `parsed_invoice_amount`, `parsed_ppw`, `parsed_ppw_date`, `parsed_due_date`, `parsed_priority`, `teams_message_id`, `chat_id`, `status` CHECK IN `('SPAM', 'IMPORTED', 'DISMISSED')`, `imported_wo_id` FK `work_orders(id)`, `reviewed_by_id` FK `users(id)`, `reviewed_at`, `created_at`, `updated_at`). Indexes: `idx_wo_spam_dept_status`, `idx_wo_spam_wo_num`. Holds improperly imported or deactivated-entity Preservation WO attempts for manual editing and import.
- **`processed_teams_messages`**: `message_id` (TEXT PRIMARY KEY), `created_at`.
- **`system_settings`**: `key` (TEXT PRIMARY KEY), `value` (TEXT), `updated_at`.
- **`quo_accounts`**: `id`, `llc_id` (UNIQUE), `api_key`, `webhook_secret`, `account_name`, `active`, `created_at`.
- **`quo_phone_numbers`**: `id`, `llc_id`, `phone_number`, `openphone_id`, `label`, `active`, `created_at`.
- **`quo_daily_stats`**: `id`, `date`, `phone_number_id`, `llc_id`, `total_calls`, `messages_sent`, `calls_missed`, `call_duration_seconds`, `last_synced_at`, `UNIQUE(date, phone_number_id)`.
- **`gmail_accounts`**: `id`, `llc_id`, `email_address`, `app_password`, `label`, `access_token`, `refresh_token`, `token_expiry`, `active`, `created_at`.
- **`gmail_daily_stats`**: `id`, `date`, `account_id`, `llc_id`, `received_count`, `sent_count`, `replied_count`, `drafted_count`, `unread_count`, `last_synced_at`, `UNIQUE(date, account_id)`.
- **`ppw_automation_logs`**: `id` (INTEGER PRIMARY KEY AUTOINCREMENT), `wo_id` (INTEGER FK `work_orders`), `comment_id` (INTEGER FK `wo_comments`), `llc_id` (INTEGER FK `llcs`), `wo_number` (TEXT NOT NULL), `llc_name` (TEXT NOT NULL), `endpoint_url` (TEXT NOT NULL), `payload` (TEXT NOT NULL JSON string), `status` (TEXT NOT NULL CHECK IN ('success', 'failed', 'disabled')), `http_status` (INTEGER), `response_body` (TEXT), `error_message` (TEXT), `attempt_count` (INTEGER NOT NULL DEFAULT 1), `created_at` (TEXT). Indexes: `idx_ppw_logs_wo` on `wo_id`, `idx_ppw_logs_created` on `created_at`. Tracks every outbound comment push to the external PPW job note automation server.

#### 7. Multi-Department Planning & Kanban Tasks Tables
- **`it_tasks`**: Department planning and task management powering the `/planning` menu across all departments (`PRESERVATION`, `RESIDENTIAL_DEVELOPMENT`, `COMMERCIAL`, `IT_SYSTEMS`). Columns: `id` (INTEGER PRIMARY KEY AUTOINCREMENT), `title` (TEXT NOT NULL), `description` (TEXT), `status` (TEXT NOT NULL DEFAULT 'TODO' CHECK IN ('TODO', 'IN_PROGRESS', 'REVIEW', 'DONE')), `priority` (TEXT NOT NULL DEFAULT 'Medium' CHECK IN ('Low', 'Medium', 'High', 'Urgent')), `assigned_to_id` (INTEGER REFERENCES `users(id)` ON DELETE SET NULL), `created_by_id` (INTEGER NOT NULL REFERENCES `users(id)` ON DELETE CASCADE), `due_date` (TEXT), `position` (INTEGER NOT NULL DEFAULT 0), `tags` (TEXT comma-separated), `department` (TEXT NOT NULL DEFAULT 'IT_SYSTEMS'), `created_at` (TEXT), `updated_at` (TEXT), `completed_at` (TEXT). Indexes: `idx_it_tasks_status` on `status`, `idx_it_tasks_assigned` on `assigned_to_id`, `idx_it_tasks_dept` on `department`.
- **`it_task_comments`**: Discussion comments on planning tasks. Columns: `id` (INTEGER PRIMARY KEY AUTOINCREMENT), `task_id` (INTEGER NOT NULL REFERENCES `it_tasks(id)` ON DELETE CASCADE), `user_id` (INTEGER NOT NULL REFERENCES `users(id)` ON DELETE CASCADE), `comment` (TEXT NOT NULL), `created_at` (TEXT). Index: `idx_it_task_comments_task` on `task_id`.

#### 8. System-Wide Notification Tables & SQLite Trigger
- **`notifications`**: Department-scoped, role-aware operational alert ledger (`id`, `department`, `category`, `severity` CHECK IN `('info', 'success', 'warning', 'urgent')`, `title`, `message`, `link`, `entity_type`, `entity_id`, `entity_ref`, `actor_id` FK `users`, `actor_name`, `target_roles` CSV default `'SUPER_ADMIN,HOD,MANAGER,BDO_MANAGER'`, `target_user_id` FK `users`, `source_history_id`, `created_at` defaulting to US Eastern `datetime('now', '-5 hours')`). Indexes: `idx_notifications_dept_created`, `idx_notifications_category`, `idx_notifications_target_user`, `idx_notifications_entity`, `idx_notifications_source_hist`.
- **`notification_reads`**: Per-user read/unread/dismissal state (`notification_id`, `user_id`, `read_at`, `dismissed`, `PRIMARY KEY (notification_id, user_id)`). Index: `idx_notification_reads_user`.
- **`notification_user_state`**: Per-user watermark (`user_id`, `last_read_all_id`, `updated_at`) powering O(1) "Mark all read" without row bloat.
- **`trg_wo_history_to_notifications`**: `AFTER INSERT ON wo_history` SQLite trigger automatically capturing work order creations, status transitions, RFO marks, BDO/CRO/team/contractor assignments, job notes/PPW notes, RTV & 48h escalations, cancellations, RD stage reverts, financial edits, and payment queue/approval events in US Time (`UTC - 5`).

---

## 9. Database Migration & Evolution Protocol

> **CRITICAL RULE:** Do NOT attempt to run `prisma migrate` or `drizzle-kit`. They do not exist here. All schema changes must be added inside `initializeDb(db)` in `src/lib/db.ts`.

### Safe Migration Patterns

#### Adding a New Column
Always inspect `PRAGMA table_info` before executing `ALTER TABLE`:
```typescript
const tableCols = db.prepare('PRAGMA table_info(work_orders)').all() as { name: string }[];
if (!tableCols.some(col => col.name === 'new_field_name')) {
  db.prepare('ALTER TABLE work_orders ADD COLUMN new_field_name TEXT DEFAULT NULL').run();
}
```

#### Modifying Constraints or Table Re-creation (SQLite Copy-and-Rename Pattern)
Because SQLite does not support `ALTER COLUMN`, to change a `CHECK` constraint or primary key:
```typescript
db.pragma('foreign_keys = OFF');
db.transaction(() => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS work_orders_new ( ... );
    INSERT INTO work_orders_new SELECT ... FROM work_orders;
    DROP TABLE work_orders;
    ALTER TABLE work_orders_new RENAME TO work_orders;
  `);
})();
db.pragma('foreign_keys = ON');
```

---

## 10. End-to-End Workflows & Business Logic

### A. Preservation Work Order Lifecycle & Gating Rules

```
[Ingested: Teams / API] ──▶ Status: 'Pending RFO' (CRO Dashboard)
                                 │
                                 ▼
                     CRO Reviews & Marks as RFO (rfo_date set)
                                 │
                                 ▼
                Status: 'Need to Assign' (Office Dashboard)
                                 │
                                 ▼
                Management Assigns BDO (Status ➔ 'Not in Action')
                                 │
                ┌────────────────┴────────────────┐
                ▼                                 ▼
    BDO Starts ('In Progress')          Reverted to CRO Dashboard
                │                       (Only HOD, Manager, BDO Manager)
                ▼                                 │
    BDO Works & Submits                           ▼
                │                       'Pending RFO' (Clears RFO & BDO)
                ▼                       or 'Follow Up' Queue
    Status: 'Submitted' / 'Re-Submitted'
                │
                ▼
    Status: 'Paid & Closed'
```

#### Preservation Gating Rules (Strict Enforcement)
1. **Rule 1 — BDO Assignment Gate:**
   - A Preservation work order **CANNOT** be assigned to a BDO unless it is marked RFO (`rfo_date IS NOT NULL && status !== 'Pending RFO'`).
   - Creation endpoints (`POST /api/work-orders`, Teams watcher / MS Teams webhook) block assigning a BDO to a Preservation order on creation; initial status is strictly `Pending RFO` awaiting CRO review.
   - Assignment endpoints (`PUT /api/work-orders/[id]` with `action: 'assign'`) return `400 Bad Request` if attempting to assign a BDO to an un-marked Preservation work order.
   - UI forms (`/work-orders/new` and modal `/work-orders/[id]`) visually lock the BDO assignment picker with explanatory guidance until the order is marked RFO by CRO.
2. **Rule 2 — Marked RFO Reversion to CRO Dashboard Gate:**
   - Once a Preservation work order is marked RFO, **ONLY BDO Manager, Manager, and HOD** (`SUPER_ADMIN`, `HOD`, `MANAGER`, `BDO_MANAGER`) have permission to move it back to the CRO dashboard.
   - This applies to:
     - Direct reversion actions: `move_to_cro` / `revert_to_cro` (moves status to `Pending RFO`, clears `rfo_date = NULL`, and clears `assigned_bdo_id = NULL`).
     - Follow-up transitions: moving to `Follow Up`, `Saved & Follow Up`, or `Completion, Submitted, and Followup`.
   - BDO members cannot move a marked-RFO order back to CRO queues (the `🔔 Follow Up` action is hidden from BDO dashboards and detail views, and API calls by non-managers return `403 Forbidden`).
   - HOD and Managers have dedicated `↩️ Move back to CRO` action buttons on both `/dashboard` (Need to Assign table) and `/work-orders/[id]` detail page.

### Previous Reference Lifecycle Diagram (Historical)
```
[Ingested: Teams / API] ──▶ Status: 'Pending RFO' (or 'Not in Action' if BDO pre-assigned)
                                 │
                                 ▼
                     Assign BDO & CRO (via Team/LLC)
                                 │
                                 ▼
                    Status: 'In field Submission'
                                 │
                                 ▼
                     Status: 'In Progress' / 'Follow Up'
                     (Logs PPW notes, vendor updates)
                                 │
         ┌───────────────────────┴────────────────────────┐
         ▼                                                ▼
Status: 'Issue' (Client / CRO)                   Status: 'RTV' (Ready to View)
(Flagged for attention)                                   │
         ▲                                                │ (If > 48h idle)
         └───────────────── Auto-Escalation ──────────────┘
                                 │
                                 ▼
                   Status: 'Submitted' / 'Re-Submitted'
                                 │
                                 ▼
                   Status: 'Paid & Closed'
```

### B. Automated RTV 48-Hour Escalation (`src/lib/db.ts`)
- **Trigger:** Checked periodically via background cron (`/api/cron/check-rtv`) and on work order queries.
- **Rule:** If a work order has been in `RTV` status for $> 48$ hours (`datetime('now', '-48 hours')`):
  1. Priority is bumped: `Low` ➔ `Medium` ➔ `High` ➔ `Urgent`.
  2. Status is changed to `Issue` with `issue_type = 'Client'`.
  3. An automatic entry is written to `wo_history`.

### C. Residential Development 6-Stage Pipeline Tracker (`RdPipelineTracker.tsx`)
```
[1. Imported] ──▶ [2. Assigned] ──▶ [3. Scheduled] ──▶ [4. In progress] ──▶ [5. RFO] ──▶ [6. Closed]
      │                 ▲
      │                 │ (If mistake made)
      └────────── Stage Revert Request ──▶ HOD/Manager Approval
```
- **Durations:** Tracks elapsed hours/minutes in each stage.
- **Vendor Arrival:** Records `vendor_arrived_at` timestamp and status flags.
- **QC Gate:** Requires photo count and QC notes before advancing to RFO.

### D. Address History Tracking (`AddressHistoryModal.tsx`)
- When viewing or creating a work order, users can click **Address History** to inspect all historical work orders at that physical location.
- Fetches matches via `/api/work-orders/by-address?address=<encoded>` using street address normalization.

### E. Deterministic BDO Color System (`bdoColor.ts`)
- Every BDO has a deterministic, high-contrast badge color computed from a DJB2 hash of their name mapped to a 24-palette theme.
- Fixed anchors exist for senior team members (e.g., Sky Blue for Robert Nelton, Amber Gold for Patrick Wilson, Emerald for Andrew Allen).

### F. Multi-Contractor Assignment & Visit Rescheduling (Residential Development)
- **Simultaneous Multi-Contractor Assignment:** Work orders in Residential Development frequently require multiple trades simultaneously (e.g., Electrical, Framing, Plumbing). Multiple contractors can be assigned concurrently via `wo_contractors` with designated roles/trades. The RD Pipeline Tracker renders interactive contractor chips with quick-add capabilities.
- **Saved Contractor Selection:** In the Assigned stage, **+ Assign Contractor** opens a saved-contractor dropdown showing name, trade, and LLC. The roster explicitly requests `department=RESIDENTIAL_DEVELOPMENT` and retains the API's existing LLC/team visibility restrictions. Selection uses the contractor ID and fills phone/trade details; already assigned IDs cannot be selected again. **Enter New Contractor** remains available for work-order-only entries; reusable profiles are managed in Contractors & Crews.
- **Assignment Loading & Persistence:** Dashboard queue rows do not include the full assignment list, so the tracker fetches `/api/work-orders/[id]/contractors` before enabling edits. Add/remove/primary changes update the visible list only after a successful save. Loading failures display retry controls, and failed saves keep the current assignments and dialog input intact.
- **Contractor Assignment Payloads:** `normalizeWoContractors` in `src/lib/woContractors.ts` accepts UI fields (`contractor_name`, `contractor_phone`) and canonical fields (`name`, `phone`). The dedicated contractor API and RD `assign_vendor` / `confirm_resident_schedule` steps use this same normalization. `setWoContractors` also validates the complete list before replacing assignments. Invalid lists, missing names, and malformed text fields return HTTP 400 from these APIs without deleting assignments or advancing the pipeline. An explicit empty list remains supported by the contractor replacement endpoint; an omitted list is rejected there.
- **Consolidated Resident Communications:** Rigid separate resident fields are superseded by `resident_notes`, allowing CROs to record full conversational narratives, access codes, and contact updates as a running log.
- **Multiple Visit Rescheduling & Audit Log:** Field visits may need to be rescheduled multiple times. Each reschedule requires a mandatory reason, automatically increments `reschedule_count`, updates `scheduled_date` and `scheduled_time`, and inserts an immutable audit log into `wo_visit_schedules`. CROs and Managers can expand the full reschedule timeline at any moment.

### G. Project Issue Lifecycle (All Departments, Any Pre-Closing Stage)
- **Flagging an Issue:** At any stage/status prior to closing (`Closed` / `Paid & Closed`), any team member can mark a project as an **Issue** (`is_issue = 1`) with required reasoning (`issue_reason`).
- **Visual Alert Banner:** An unmistakable orange/amber alert banner is pinned to the work order header across both the pipeline tracker and detail views, highlighting who raised the issue, when, and the reason.
- **Resolving to Active:** When field or operational blockers are resolved, a user clicks **Mark Active** and enters a resolution comment (`issue_resolved_comment`). The project returns to active status (`is_issue = 0`), and both the issue raise and resolution are recorded in `wo_history`.

### H. CRO Phone Sell Tracking (Sell Only) & Material Receipts
- **Field Material Sales:** CROs frequently sell surplus materials, salvage items, or equipment over the phone or on-site to recover costs. **Strict Rule: Only Phone Sells are permitted (BUY transactions are removed).**
- **Receipt Upload Support (PDF & Images):** When recording a phone sell, CROs and users can upload proof of receipt in either PDF (`.pdf`) or image format (`.png, .jpg, .jpeg, .webp, .gif`) via the dedicated `/api/upload` endpoint. Uploaded receipts are saved to `public/uploads/receipts/` and linked directly with a "📄 View Receipt" action for instant preview.
- **Stage Windows:** Allowed during `In progress` or the preceding stage (`Scheduled`) in Residential Development, and whenever an order is active with CRO in Preservation and Commercial.
- **Ledger & Receipts:** Records item name/description, transaction type (enforced `sell`), dollar amount, receipt reference number, receipt URL, and original receipt filename in `wo_phone_sells`. Items are itemized in real-time within the work order detail, financial rollup, and RD pipeline views.
- **Preservation BDO Phone Sell Rules:**
  - A BDO should **not** see phone sell options: the quick action `📱 Phone Sell` button, the `+ Record Phone Sell` card header button, the deletion `✕` buttons, and the record modal are hidden from BDOs in Preservation. The API enforces 403 Forbidden if a BDO attempts to record or delete phone sells in Preservation (`POST/DELETE /api/work-orders/[id]/phone-sells`).
  - A BDO **can only see the records** of phone sells: the read-only card with item names, SELL badges, amounts, receipt references, and attached files remains fully visible for informational and accounting transparency.

### I. Onsite Job Declaration, Payment Queue & Investor Batch Emailing
- **Onsite Job Declaration:** In the `In progress` stage, CROs evaluate whether the project is an Onsite Job requiring direct contractor/crew payment disbursements (`is_onsite_job = 1`).
- **Universal Payment Requests:** Payment requests can be submitted at any stage before closing across all departments, categorized as:
  - `Advance payment`
  - `Partial payment`
  - `Final Payment`
- **Preservation BDO Payment Request Isolation:**
  - In Preservation, a BDO should **not** see Payment requests or payment disbursal options.
  - The `Payment Requests` link in the Preservation sidebar navigation is hidden for BDOs.
  - The `/payments` queue page displays an access restriction message when navigated to by BDO users.
  - The quick action `💳 Request Payment` button and the entire `Payment Requests & Disbursals` card on the work order detail page are hidden for BDOs in Preservation.
  - The backend endpoints (`GET/POST /api/payments`, `GET /api/work-orders/[id]`) omit or forbid payment requests for BDOs in Preservation.
- **Preservation BDO Manual Contractor Payment Editing:**
  - Unlike Residential Development (where payments route through Accounts payment requests or formal closed financial edit approval requests), in Preservation a BDO **can edit contractor payment manually** directly within the financials modal or during work order submission.
  - When manually modifying `contractor_payment`, an explanatory comment (`contractor_payment_manual_comment`) is mandatory to preserve complete audit integrity in `wo_history` and `wo_comments`.
- **Centralized Queue & Dispatch (`/payments`):** Created requests are staged in `payment_requests` with status `QUEUED`. **Critical Rule: No emails are sent when creating a payment request.** Payment requests are held in the queue until intentionally processed.
- **Payment Session Recovery:** A missing or expired login returns HTTP 401 before a payment is created. Both the work-order detail and Residential pipeline payment forms display `PaymentSessionRecovery` inline, keep all entered values in the open form, and disable submission until `/api/auth/me` confirms the original user has signed in again in a separate tab. The user then explicitly submits again; recovery never automatically replays a payment. Session expiry and backend authentication requirements remain unchanged. Checks: `node scripts/test-payment-session.cjs` (isolated SQLite; no application database or outbound emails).
- **Single vs. Batch Queue Processing (Email Dispatch):**
  - **Emails are sent ONLY when requests are processed from the Payment Requests & Disbursal Queue (`/payments`).**
  - **Single Dispatch:** A user processes an individual queued payment request. The system sends an individual notification email to the LLC investor/owner (from `llcs.llc_email`) and alerts Account & Compliance.
  - **Batch Dispatch:** CROs/managers select multiple queued requests across projects. The system generates a single, consolidated HTML email containing an itemized summary table sent to each LLC owner/investor (originating from the LLC's dedicated sender email `llcs.llc_email`) and dispatches a unified batch schedule to the Account & Compliance team.
- **Account & Compliance Review & Settlement:** Account officers audit requests, add compliance notes, and approve or mark items `PAID` with recorded disbursement dates.

### J. Client Pay Date Tracking (Expected vs Confirmed)
- Prior to closing a work order, CROs and Account & Compliance officers can log the expected or confirmed payment date from the client (`client_pay_date`, `client_pay_date_type`).
- Tracks updater user ID, timestamp, and notes (`client_pay_date_notes`), enabling financial reconciliation and cash-flow forecasting before final job closure.

### K. Residential Child Work Orders & Master Project Scope Hierarchy
- **Purpose & Scope Breakdown:** Residential Development projects frequently involve large, multi-phase renovations requiring separate subcontractors, scopes, and milestones (e.g. Rough-in Plumbing, Drywall, Electrical Trim, Change Orders). Child Work Orders enable granular milestone tracking under a Master Work Order.
- **Auto-Generated Child Numbering:** Child work orders automatically follow the naming standard: `<PARENT_WO_NUMBER>-C1`, `-C2`, `-C3`, etc., via `getNextChildWoNumber(parentWoId)`.
- **Property & Client Inheritance:** Creating a child work order automatically inherits the parent's `address`, `client_id`, `llc_id`, `department` (`RESIDENTIAL_DEVELOPMENT`), and resident details (`resident_name`, `resident_phone`, `resident_status`), ensuring zero data re-entry.
- **Independent 6-Stage RD Lifecycle:** Each child work order has its own independent 6-stage RD pipeline (`Imported` ➔ `Assigned` ➔ `Scheduled` ➔ `In progress` ➔ `RFO` ➔ `Closed`), distinct contractor assignment, schedule date, and approval budget.
- **Project-Level Financial Aggregation (`getProjectFinancials`):**
  - When viewing either a parent or any child work order, the system computes the entire project tree's combined financial metrics:
    - **Total Approved Budget:** Sum of parent + all children `invoice_amount`.
    - **Total Invoiced to Client:** Sum of parent + all children `client_invoice_amount`.
    - **Total Contractor Cost:** Sum of parent + all children `contractor_payment`.
    - **Total Phone Sell Credits:** Sum of all recorded phone sell receipts across parent and children.
    - **Project Net Margin:** `Total Invoiced - Total Contractor Cost + Total Phone Sells`.
    - **Net Margin Percentage:** Computed against total revenue.
- **Parent Closing Guard & Visual Badging:**
  - If a parent work order reaches `RFO` or `Closed` while one or more child work orders are still active (not yet closed), the system displays an amber warning banner alerting team members of pending child scopes.
  - The Residential Kanban Board, Stage List view, and main Work Order table display badges: `📁 X children` on parent orders, and `↳ Child of [Parent WO#]` on child orders.
  - Dedicated API endpoints: `GET /api/work-orders/[id]/children` and `POST /api/work-orders/[id]/children`.
- **Audit Logging:** Creating a child work order automatically records history entries in both the child work order and the parent work order audit log (`wo_history`).

### L. Financial Corrections After Residential Closure
- **Supported Fields:** Invoiced Amount to Client (`client_invoice_amount`), Contractor Payment (`contractor_payment`), and Approval Amount (`invoice_amount`). `client_invoice_amount` defaults to and mirrors `invoice_amount` on Residential creation/updates unless explicitly diverged.
- **Requesting CRO:** A Residential CRO must have access through a direct work-order assignment, multi-CRO assignment, assigned team, LLC membership, or LLC team. The work order must be `Closed` or `Paid & Closed`, with `rd_stage` either unset or `Closed`. The CRO submits the field, exact new amount (zero or positive, at most two decimal places), and a required reason. Submitting a request does not modify financial values.
- **Review:** Residential HOD, MANAGER, BDO_MANAGER, and SUPER_ADMIN can approve or reject. Approval applies only the requested field and keeps stage, status, and submitted timestamp unchanged. Existing manager direct-edit permissions remain unchanged; CROs still cannot directly edit closed work orders.
- **Consistency:** Request creation and review use SQLite immediate transactions with audit logging in `wo_history`. Duplicate pending requests for the same WO/field are blocked. Approval rejects already-resolved requests, reopened work orders, or requests whose original amount no longer matches the current amount. Rejected requests leave values unchanged. The requesting CRO can withdraw a pending request (`CANCELLED`) and submit a replacement.
- **UI:** `RdFinancialEditRequests.tsx` appears on closed work orders inside the shared pipeline tracker (dashboard modal and detail page). It displays old/proposed amounts, reason, requester, review status/notes, and UTC−5 timestamps. The Residential **Approvals** tab includes the correction queue and optional review history; its badge/card/banner total includes financial corrections and stage rollbacks.
- **Validation:** `node scripts/test-rd-financial-edits.cjs` runs isolated SQLite and API regression checks without accessing `winbdo.db`.

---

## 11. External Integrations & Background Daemons

### 1. Microsoft Teams & Azure Graph API (`azureTeams.ts`)
- **Credentials:** Uses Azure Client Credentials Flow (`https://login.microsoftonline.com/{tenantId}/oauth2/v2.0/token`) with scope `https://graph.microsoft.com/.default`.
- **Token Cache:** In-memory token cached with 60-second expiration buffer.
- **Message Parsing:** `parseTeamsMessage()` extracts WO number, address, client, LLC, work type, priority, and due dates using multi-regex parsing and HTML-to-text stripping.
- **Entity Matching:**
  - Fast Exact Match (normalized lowercase).
  - Levenshtein Distance & Token Substring Matching (tolerant of spelling variations).
- **Auto-Reply:** Upon ingesting a work order from Teams, the bot automatically posts a confirmation reply to the thread.

### 2. Teams Background Services (`instrumentation.ts`)
- **Auto-Sync Service (`teamsSyncService.ts`):** Polls the configured Teams group chat every 60 seconds. Messages from bots or automated workflows are ignored.
- **Teams Watcher Service (`teamsWatcherService.ts`):** Runs every 15 minutes. Scans Teams messages from the past 24 hours that failed to create a work order (e.g., due to an unrecognized client or LLC), attempts re-matching against newly added clients/LLCs, and recovers missed work orders automatically.

### 3. Quo (OpenPhone) VOIP Integration (`quo.ts`)
- **API Base:** `https://api.quo.com/v1`.
- **Capabilities:** Imports phone numbers for each LLC and aggregates daily call metrics (total calls, missed calls, messages sent, call duration in seconds).
- **Webhooks:** Ingests live call/message events via `/api/webhooks/quo`.

### 4. Gmail IMAP Direct Integration (`gmail.ts`)
- **Native Implementation:** Connects via raw Node.js `tls.connect(993, 'imap.gmail.com')` using Google App Passwords. Requires no third-party npm packages. Sockets cleanly destroy on timeout/error/close.
- **Keyword Filtering:** Automatically excludes noise emails containing keywords like `ppw`, `verification code`, `otp`, and `login code` using `gmail_excluded_keywords`.

### 4b. Background Communication Auto-Sync Daemon (`communicationSyncService.ts`)
- **Schedule:** Registered in `src/instrumentation.ts` and `src/lib/db.ts`; runs automatically every **15 minutes** (`COMM_SYNC_INTERVAL_MS = 900000`) with a smart boot delay (20s minimum, or remaining interval if synced recently) and `.unref()` timers.
- **Non-Blocking & Concurrency-Locked:** Protected by `global.__commAutoSyncRunning` mutex so overlapping auto/manual runs return cleanly without duplicating API calls. Uses `AbortSignal.timeout(15000)` on HTTP fetches, `setImmediate` event-loop yields between accounts/lines, and SQLite `busy_timeout = 5000` in WAL mode.
- **Metadata Persistence (`system_settings`):** Stores UTC ISO timestamps in `comm_last_sync_at`, `comm_last_sync_quo_at`, `comm_last_sync_gmail_at`, `comm_last_sync_source` (`'auto' | 'manual'`), `comm_last_sync_status` (`'success' | 'partial' | 'error'`), and `comm_last_sync_summary` (JSON).
- **Endpoints & UI Display:** Exposed via `GET/POST /api/kpi/communications/sync`, `GET /api/kpi/communications`, and `GET /api/admin/communications`. Displayed in US Eastern Time (UTC - 5) with relative age and source badge on the Dashboard `CommunicationKpis` widget, `/communications`, and `/admin/communications` (which also silently auto-refresh every 60s when visible).

### 5. Open API for Work Order Creation
- **Primary Endpoint:** `POST /api/work-orders/add` (also accepts `POST /api/work-orders`).
- **Authorization:** System API key via header `x-api-key: <key>`, `Authorization: Bearer <key>`, or URL parameter `?api_key=<key>`. Unrestricted calls from third-party tools are accepted via fallback integration user.
- **Payload Contract:**
```json
{
  "wo_number": "WO-99214",
  "address": "123 Main St, Austin, TX 78701",
  "client_name": "Guardian Asset Management",
  "work_type": "Initial Grass Cut",
  "invoice_amount": 175.00,
  "priority": "High",
  "due_date": "2026-11-05",
  "resident_info": "(RD only) Resident contact, occupancy, access instructions",
  "wo_item_details": "(RD only) Line-item scope/description details",
  "comment": "Gate code is #1234"
}
```

### 6. Multipart Receipt Upload API
- **Endpoint:** `POST /api/upload`
- **Supported Formats:** PDF (`application/pdf`) and Images (`image/jpeg`, `image/png`, `image/webp`, `image/gif`).
- **File Size Limit:** 25 MB max.
- **Storage Path:** `public/uploads/receipts/` (creates directory automatically if missing).
- **Response Contract:**
```json
{
  "url": "/uploads/receipts/1729871234567-receipt.pdf",
  "filename": "1729871234567-receipt.pdf",
  "originalName": "receipt.pdf",
  "size": 245100
}
```

### 7. Child Work Order Endpoints
- **Endpoints:**
  - `GET /api/work-orders/[id]/children`: Returns `{ children: WorkOrder[], nextChildWoNumber: string, projectFinancials: ProjectFinancials }`.
  - `POST /api/work-orders/[id]/children`: Creates a child work order under parent `[id]`. Auto-inherits address, client, LLC, and resident info. Body supports: `wo_number`, `child_scope`, `invoice_amount`, `due_date`, `assigned_cro_id`, `vendor_name`, `vendor_phone`, `contractor_ids`. Logs entries to both child and parent history.
  - `POST /api/work-orders/[id]/phone-sells`: Records a phone sell (`transaction_type = 'sell'`) with `receipt_url` and `receipt_filename`.

### 9. PPW Job Note External Automation Integration (`src/lib/ppwAutomationService.ts`)
- **Purpose:** Automatically forwards work order comments to an external automation server that posts them as Job notes in Property Preservation Wizard (PPW).
- **LLC Scoping & Multi-LLC Support:**
  - Each LLC entity has a `ppw_automation_enabled` flag (1 or 0) and an optional `ppw_webhook_url` override.
  - When enabled without a custom URL, requests fall back to the global webhook URL in `system_settings` (`ppw_automation_webhook_url`).
  - An optional `ppw_automation_api_key` can be sent via `x-api-key` header for secure authentication.
- **Workflow & CRO Experience:**
  - When a comment is added via `POST /api/work-orders/[id]/comments`, WinOps checks if PPW automation is enabled for the work order's LLC.
  - If enabled, the manual CRO prompt modal is automatically bypassed, setting `ppw_job_note_status = 'Updated'` on the work order.
  - The dispatch to the external automation server is executed asynchronously with an 8-second timeout (`AbortController`) to prevent blocking or degrading user response times.
  - Outbound attempts are logged into `ppw_automation_logs` with payload, response body, HTTP status, and attempt counter.
  - In the Work Order Detail UI, comments display status badges: `⚡ PPW Synced`, `⚠️ PPW Sync Failed [Retry]`, or skipped/disabled states.
  - Users can trigger manual retries via `POST /api/work-orders/[id]/comments/retry-ppw`.
- **Payload Contract:**
```json
{
  "event": "wo_comment_added",
  "wo_id": 1155,
  "wo_number": "4285147-1",
  "llc_id": 11,
  "llc_name": "Credence",
  "comment_id": 4821,
  "comment": "Lockbox changed to 4521 and grass cut completed.",
  "comment_type": "general",
  "ppw_number": "123456",
  "ppw_job_note_status": "Updated",
  "address": "459 Franklin Rd, Franklin, TN 37069",
  "work_type": "Final Secure",
  "author": {
    "id": 23,
    "name": "Emily Clark",
    "role": "CRO"
  },
  "created_at": "2026-11-09T09:30:00-05:00",
  "timestamp": 1794234600000
}
```
- **Authentication & Headers:**
  - Remote automation webhooks (such as the Playwright-powered `Preserv-Auto PPW Webhook` daemon) require API key authentication passed via either header:
    - `x-api-key: <API_KEY>`
    - `Authorization: Bearer <API_KEY>`
  - WinOps resolves the API key hierarchically: per-LLC override (`llcs.ppw_api_key`) falling back to the global setting (`system_settings.ppw_automation_api_key`).
- **Author Name Attribution & Note Formatting:**
  - In PPW, notes are logged under the bot's service account without exposing the specific WinOps user who commented.
  - Outbound payloads automatically prefix the note text with the user's name: `[Author Name]: <comment>` (e.g. `[Simon Boliver]: Locks changed on front door`) unless already prefixed.
  - The payload also explicitly supplies top-level fields: `author_name`, `posted_by`, `user_name`, and nested `author: { id, name, email, role }`, ensuring the external automation bot receives author metadata in every supported format.
- **Asynchronous Queue Architecture (Decoupled Comment Posting):**
  - Comments on work orders are inserted immediately into `wo_comments` with `ppw_sync_status = 'queued'` (if LLC automation is active) or `'skipped'`.
  - The HTTP route (`POST /api/work-orders/[id]/comments`) responds in <20ms without blocking on the remote automation bot.
  - A background queue daemon (`startPpwQueueService`) runs every **30 seconds** (singleton daemon registered in `instrumentation.ts` and `db.ts`), pulling queued comments and dispatching them sequentially with a generous 60s timeout to allow Playwright browser tasks to complete without timeouts.
  - An immediate asynchronous trigger (`triggerPpwQueueProcessing()`) kicks off queue drain ~300ms after comment insertion when idle.
  - Retry endpoint (`POST /api/work-orders/[id]/comments/retry-ppw`) updates comment to `ppw_sync_status = 'queued'` and kicks the queue.
  - External cron endpoint: `GET|POST /api/cron/ppw-queue`.
- **Admin Management & Connectivity Testing:**
  - Located at `/admin/llcs` via the `⚡ PPW Automation` modal and inline LLC table badges (`⚡ PPW Auto: Active` / `⚡ PPW Auto: Off`).
  - Dedicated "PPW Automation API Key" input fields in both Add LLC and Edit LLC modals.
  - Management can test connectivity to any webhook URL with a test ping (`POST /api/admin/ppw-automation` with `action: 'test'` and optional `apiKey`), inspect recent outbound audit logs, and toggle automation per LLC.
  - Test ping verifies both HTTP 200 (direct accept) and HTTP 422 (successful bot authentication where dummy test WO was searched in PPW).

#### 9b. Residential Development Single Common PPW PUSH Webhook (`/rd/ppw-webhook`)
- **Strict Isolation from Preservation:** Residential Development uses **one shared** outbound PUSH webhook configured in `system_settings` (`rd_ppw_automation_enabled`, `rd_ppw_automation_webhook_url`, `rd_ppw_automation_api_key`), never falling back to per-LLC URLs or Preservation settings.
- **All Comments Covered:** Every comment inserted on a `RESIDENTIAL_DEVELOPMENT` work order — both manual comments (`POST /api/work-orders/[id]/comments`) and system/workflow comments (`PUT /api/work-orders/[id]`, `/api/rd/stage-reverts`, `phone-sells`, `schedules`, `children`, `work-orders`, `cancellations`, `payments`, `mailer.ts`) — routes through `insertWoCommentWithPpwSync` / `isPpwAutomationEnabledForWo`.
- **Payload & Delivery:** Asynchronous sequential delivery via the existing 30s PPW queue worker (`processPpwQueue`), sending `event: 'wo_comment_added'`, `department: 'RESIDENTIAL_DEVELOPMENT'`, `wo_number`, `llc_name`, `client_name`, `rd_stage`, `ppw_number`, `address`, `work_type`, `comment` (`[Author Name]: ...`), `note`, `job_note`, `raw_comment`, `author`, and `created_at` (US UTC-5) with optional `x-api-key` and `Authorization: Bearer <key>` headers. Failures raise `RESIDENTIAL_DEVELOPMENT` notifications and show per-comment Retry buttons.
- **Endpoints & UI:** `GET/POST /api/rd/ppw-webhook` (supports `save`, `test`, `generate_key`, `process_queue`, strictly RBAC-gated to RD HOD / Super Admin) and `/rd/ppw-webhook` (configuration, test ping, queue status, integration contract, and RD-only delivery logs). `POST /api/work-orders/[id]/comments/retry-ppw` also validates department and `comment.wo_id`.

### 10. Work Order Cancellation Request & Approval Workflow (`wo_cancellation_requests` & `/api/work-orders/cancellations`)
- **Purpose:** Field CROs cannot unilaterally cancel active work orders. When cancellation is necessary (e.g. client cancellation, duplicate order, contractor unavailable), CROs submit a cancellation request that is routed to HOD and Managers for formal approval or rejection. **Preservation BDOs (`role === 'BDO'`) cannot cancel or request cancellation of work orders** (both single and bulk endpoints return `403`, and the UI hides all cancel controls while preserving multi-select XLSX/CSV export). `BDO_MANAGER` retains full direct cancel and approval powers.
- **Data Lifecycle:**
  - CRO requests cancellation via `POST /api/work-orders/[id]` (`action: 'cancel'`), creating a `wo_cancellation_requests` row (`status = 'PENDING'`) and marking `work_orders.cancellation_status = 'PENDING_APPROVAL'`. The work order retains its current status (`Pending RFO`, `In Progress`, etc.).
  - Pending requests populate the HOD & Manager `Work Order Cancellation Requests Queue` on `/dashboard` and trigger an urgent notification banner and stat card alert.
  - HOD / Manager reviews the request via `POST /api/work-orders/cancellations`:
    - **Approve:** Updates request status to `APPROVED`, sets `work_orders.status = 'Cancelled'` and `cancellation_status = 'APPROVED'`, and logs audit records to `wo_history` and `wo_comments`.
    - **Reject:** Clears `work_orders.cancellation_status = NULL` (keeping the order in its original active workflow status), sets request status to `REJECTED`, requires rejection notes, and notifies the requester through audit logs.
- **Endpoints:**
  - `GET /api/work-orders/cancellations`: Lists cancellation requests filtered by department and status (`PENDING` by default, `ALL`, `APPROVED`, `REJECTED`).
  - `POST /api/work-orders/cancellations`: Body: `{ action: 'approve' | 'reject', requestId: number, reviewNotes?: string }`. Enforces `isAdmin(user.role)`.


---

## 12. Frontend Architecture & Design Standards

### Strict Styling Rules
1. **NO TAILWIND:** Do NOT import or generate Tailwind classes (`flex`, `p-4`, `bg-blue-500`, etc.).
2. **USE DESIGN TOKENS:** All components must utilize the CSS variables defined in `src/app/globals.css`.

### Core Design Tokens (Dark & Light Mode)
WinOps supports dynamic theme switching between **Deep Navy Dark Mode** (default) and **Executive Slate Light Mode** via `[data-theme="light"]` attributes and CSS custom properties:

```css
/* Backgrounds */
--bg-primary: #0a0e1a;      /* Dark: Deep navy | Light: #f8fafc slate-50 */
--bg-secondary: #111827;    /* Dark: Charcoal navy | Light: #ffffff crisp white */
--bg-tertiary: #1a2035;     /* Dark: Navy surface | Light: #f1f5f9 slate-100 */
--bg-card: #151c2e;         /* Dark: Elevated card | Light: #ffffff crisp white */
--bg-card-hover: #1c2540;   /* Dark: Hover card | Light: #f8fafc slate-50 */
--bg-input: #0d1220;        /* Dark: Input surface | Light: #ffffff white */

/* Borders & Accents */
--border-primary: #2a3451;  /* Dark: Slate border | Light: #cbd5e1 slate-300 */
--border-secondary: #1e2742;/* Dark: Subtle border | Light: #e2e8f0 slate-200 */
--accent-primary: #6366f1;  /* Indigo primary button & link color */
--accent-primary-hover: #818cf8;

/* Typography */
--text-primary: #f1f5f9;    /* Dark: High contrast white | Light: #0f172a slate-900 */
--text-secondary: #94a3b8;  /* Dark: Slate secondary | Light: #475569 slate-600 */
--text-muted: #64748b;      /* Slate-500 labels, hints, captions */
--text-tertiary: #64748b;

/* Theme-aware Accent Text Tokens (Dark: luminous | Light: WCAG-AA >= 5:1 on white) */
--text-emerald: #10b981;        /* Light: #047857 */
--text-emerald-bright: #34d399; /* Light: #047857 */
--text-green-bright: #4ade80;   /* Light: #15803d */
--text-blue: #60a5fa;           /* Light: #1d4ed8 */
--text-blue-soft: #93c5fd;      /* Light: #1d4ed8 */
--text-sky: #38bdf8;            /* Light: #0369a1 */
--text-cyan: #22d3ee;           /* Light: #0e7490 */
--text-cyan-soft: #67e8f9;      /* Light: #0e7490 */
--text-indigo: #a5b4fc;         /* Light: #4338ca */
--text-indigo-soft: #c7d2fe;    /* Light: #4338ca */
--text-violet: #a78bfa;         /* Light: #6d28d9 */
--text-violet-soft: #c4b5fd;    /* Light: #6d28d9 */
--text-amber: #f59e0b;          /* Light: #b45309 */
--text-amber-bright: #fbbf24;   /* Light: #b45309 */
--text-red: #f87171;            /* Light: #b91c1c */
--text-red-soft: #fca5a5;       /* Light: #b91c1c */
```

### Theme System Architecture
- **State Provider:** `src/contexts/ThemeContext.tsx` provides `{ theme, toggleTheme, setTheme }` and syncs with `localStorage.getItem('winbdo_theme')` across browser tabs.
- **Zero-FOUC Prevention:** Synchronous inline script in `src/app/layout.tsx` (`<head>`) inspects `localStorage` and applies `data-theme` and `.theme-light` before DOM paint, eliminating flash of mismatched theme.
- **Theme Controls:** `src/components/ThemeToggle.tsx` provides:
  - `variant="pill"` (`[ 🌙 Dark | ☀️ Light ]` segmented toggle) placed in the Dashboard Sidebar footer and Login page top-right corner.
  - `variant="compact"` (compact micro-animated button) placed in the Mobile Topbar.
- **Automatic Contrast:** Status badges, priority tags, buttons, modals, and tables automatically map to high-contrast WCAG-compliant tones in both light and dark modes.

### Standard Component Patterns
- **Theme Toggle:** `<ThemeToggle variant="pill" showLabel={true} />` or `<ThemeToggle variant="compact" />`.
- **Buttons:** `<button className="btn btn-primary">`, `btn-secondary`, `btn-ghost`, `btn-danger`.
- **Badges:** `<span className="badge badge-warning">`, `badge-success`, `badge-danger`.
- **Cards:** `<div className="card">` with `.card-header`, `.card-title`, and `.card-body`.
- **Modals:** Modal overlay with `.modal-backdrop` and `.modal-content` containing header, body, and footer.
- **Tables:** `<table className="data-table">` with `SortableTh` headers and `Pagination` controls.

---

## 13. Dos and Don'ts Checklist

### ❌ NEVER DO THIS:
- ❌ **NEVER install or use TailwindCSS.** Keep all styles in Vanilla CSS or CSS modules.
- ❌ **NEVER drop or delete the database file (`winbdo.db`).** Production and local work orders, assignments, and histories reside here.
- ❌ **NEVER remove the Next.js rule comment block from `AGENTS.md`.** `next dev` will automatically re-add it and create git conflicts.
- ❌ **NEVER hardcode machine-local time.** Always use `src/lib/timezone.ts` to compute dates and times in US Time (UTC - 5).
- ❌ **NEVER bypass `resolveApiCaller` or `getAuthUser` in API routes.**
- ❌ **NEVER run non-atomic migrations.** Always check column existence via `PRAGMA table_info` before executing `ALTER TABLE`.
- ❌ **NEVER mark non-grass/non-snow work types as seasonal.** Only Grass Cut and Snow Removal are seasonal in WinOps.

### ✅ ALWAYS DO THIS:
- ✅ **ALWAYS update this `PROJECT_KNOWLEDGE_BASE.md` file whenever making schema or architectural changes.**
- ✅ **ALWAYS check foreign keys and use WAL mode pragmas when opening SQLite connections.**
- ✅ **ALWAYS log state transitions in `wo_history` when modifying work order status or assignments.**
- ✅ **ALWAYS use `@/` alias for module imports (`@/lib/*`, `@/components/*`, `@/contexts/*`).**
- ✅ **ALWAYS test TypeScript compilation via `npx tsc --noEmit` before concluding work.**

---

## 14. Living Knowledge Protocol (How to Update This File)

This document is designed to prevent context loss across different AI models, IDE switches (Cursor, Windsurf, Claude Code, Antigravity, etc.), and developer handoffs.

### When to Update
Any agent or engineer modifying the repository MUST update this file if their changes involve:
1. Adding, modifying, or removing a table or column in `src/lib/db.ts`.
2. Adding or altering an API route in `src/app/api/`.
3. Changing status lists, pipeline stages, or business workflow rules.
4. Adding an external integration or background service.
5. Introducing a new global CSS variable or reusable component.

### How to Update
1. Navigate to the relevant section (e.g., Section 8 for schema changes, Section 11 for integration changes).
2. Modify or add the documentation to reflect the new state.
3. Scroll to [Section 15: Changelog](#15-project-changelog--architecture-evolution-log) below and append a new entry using the standard format:
   ```markdown
   ### [YYYY-MM-DD] - Brief Description of Change
   - **Author / Agent:** <Model / Name>
   - **Files Affected:** `path/to/file1.ts`, `path/to/file2.tsx`
   - **Summary:** Summary of what was modified, added, or resolved.
   ```

---

## 15. Project Changelog & Architecture Evolution Log

### [2026-11-18] - Version 2.9.21: Preservation RFO Assignment Gate & Reversion to CRO Enforcement
- **Author / Agent:** Antigravity / Google DeepMind
- **Files Affected:**
  - `src/app/api/work-orders/[id]/route.ts` (Enforced Preservation rule blocking BDO assignment in `case 'assign'` if not marked RFO; added `case 'move_to_cro'` / `case 'revert_to_cro'` strictly for `isHodOrManager` resetting status to `'Pending RFO'`, clearing `rfo_date = NULL`, clearing `assigned_bdo_id = NULL`, and recording audit trails in `wo_history` and `wo_comments`; in `case 'change_status'` and `case 'follow_up'`, restricted moving marked-RFO Preservation orders back to CRO dashboard queues to `isHodOrManager`).
  - `src/app/api/work-orders/route.ts` (Blocked `assigned_bdo_id` on work order creation for Preservation department since new orders must start in `'Pending RFO'` awaiting CRO review).
  - `src/lib/azureTeams.ts` (Ensured newly ingested Teams messages in Preservation start with `assignedBdoId = null` and `initialStatus = 'Pending RFO'`, preventing auto-assigning BDO before CRO review; gated existing WO auto-assignment to only assign BDO if already marked RFO).
  - `src/app/(dashboard)/work-orders/new/page.tsx` (Locked BDO assignment select for Preservation with informational notice explaining that BDO assignment is only available after CRO marks the work order RFO).
  - `src/app/(dashboard)/work-orders/[id]/page.tsx` (Replaced `👤 Assign BDO` with `👥 Assign CRO Team` in header and actions for un-marked Preservation orders; added `↩️ Move back to CRO` action button and modal for HOD/Manager; locked BDO assignment select in assign modal if not marked RFO; restricted `Follow Up` status options in change status modal to `isHodOrManager` for marked-RFO orders; removed `🔔 Follow Up` button for BDO in `In Progress`).
  - `src/app/(dashboard)/dashboard/page.tsx` (Added `↩️ Back to CRO` button in HOD/Manager `Need to Assign` table; removed `🔔 Follow Up` button from BDO `Active Work Orders` table).
  - `PROJECT_KNOWLEDGE_BASE.md` (Updated Version to 2.9.21, updated Section 10.A Preservation lifecycle and gating rules, and appended Section 15 changelog).
- **Summary:**
  - Enforced that for Preservation department only, a work order cannot be assigned to a BDO unless it is marked RFO (`rfo_date IS NOT NULL && status !== 'Pending RFO'`).
  - Enforced that if a Preservation work order is marked RFO, only BDO Manager, Manager, and HOD can move it back to the CRO dashboard.
  - Provided full UI workflows and modal actions for HOD/Manager to move work orders back to the CRO dashboard with optional reasoning notes.

### [2026-11-06] - Version 2.9.9: Preservation Client Discount Rate Management Bugfix & Department Isolation Enforcement
- **Author / Agent:** Gemini 3.8 Flash / Antigravity IDE
- **Files Affected:**
  - `src/app/(dashboard)/admin/llcs/page.tsx` (Fixed "+ Add Client Discount" button in Edit LLC modal: added `preservationClients` state and `fetchPreservationClients` function ensuring Preservation clients are always available in the discount dropdown regardless of active department switcher filter; fixed client ID and discount rate comparison to handle both number and string types; allowed 0% rates; added input validation with actionable toasts; hooked Enter key on discount rate input to trigger discount addition instead of premature modal form submission; updated `handleSaveEdit` to auto-fold any client discount pending in the input fields so discounts are never lost on save; updated dropdown filter to use numeric comparison).
  - `src/app/api/work-orders/[id]/route.ts` (Enforced strict Preservation-only isolation for discount calculations via `isPreservationWo = !workOrder.department || workOrder.department === 'PRESERVATION'`, completely excluding Commercial and Residential Development work orders).
  - `src/app/(dashboard)/work-orders/[id]/page.tsx` (Enforced strict Preservation-only isolation for "Discounted Approval" KPI card and Info item via `isPreservationWo`, ensuring Commercial and RD work orders never display Preservation discounts).
  - `PROJECT_KNOWLEDGE_BASE.md` (Updated Version to 2.9.9 and appended Section 15 changelog).
- **Summary:**
  - Resolved the bug where clicking "+ Add Client Discount" in the LLC Edit modal did nothing or failed to save due to missing Preservation clients in non-Preservation department views and type mismatch between string select values and numeric client IDs.
  - Implemented automatic inclusion of pending client discount inputs during modal save (`handleSaveEdit`), ensuring entered rates are never dropped.
  - Verified and strictly enforced the Preservation-only discount calculation logic across APIs and detail views, preventing unintended discount computation on Commercial work orders.
- **Author / Agent:** Gemini 3.8 Flash / Antigravity IDE
- **Files Affected:**
  - `src/app/api/work-orders/add/route.ts` (GET specifications endpoint: added `availableLLCs` and `availableLlcs` arrays with `id`, `name`, `llc_name`, and `department`; added `availableLLCsCount`; added `llc_name` string support in `optionalFields` and `fieldDescriptions`; added `llc_id` and `llc_name` to `samplePayload`)
  - `src/app/api/work-orders/route.ts` (POST creation handler: added automatic resolution of `llc_id` from `llc_name` scoped by department when `llc_id` integer is omitted by external API callers)
  - `src/app/api/admin/api-urls/route.ts` (Included `availableLLCs` directory with department distinction, `llcsCount`, and updated sample payload)
  - `src/app/(dashboard)/admin/api-urls/page.tsx` (Added `llc_id` and `llc_name` documentation to JSON Request Payload Attributes table)
  - `PROJECT_KNOWLEDGE_BASE.md` (Updated Version to 2.9.8 and appended Section 15 changelog)
- **Summary:**
  - Added full LLC entity metadata with department distinction to `GET /api/work-orders/add` (`availableLLCs`: `[{ id, name, llc_name, department }]`).
  - Added automatic entity name matching for `llc_name` in `POST /api/work-orders/add` and `POST /api/work-orders`, allowing third-party callers to provide either an integer `llc_id` or a string `llc_name` (e.g., `"Expert"`, `"Prime"`).

### [2026-11-05] - Version 2.9.7: External Work Order Creation API Enhancements (/api/work-orders/add)
- **Author / Agent:** Gemini 3.8 Flash / Antigravity IDE
- **Files Affected:**
  - `src/app/api/work-orders/add/route.ts` (GET specifications endpoint: added `availableClients` array with client IDs, names, and departments, `availableClientsCount`, explicit `approval_amount` and `received_date` parameters with aliases `invoice_amount` and `created_date`, detailed field descriptions, and sample payload)
  - `src/app/api/work-orders/route.ts` (POST creation handler: supported `received_date` parameter to set custom `created_date`; ensured `approval_amount` is handled and returned in API responses)
  - `src/app/api/admin/api-urls/route.ts` (Included `availableClients` list, `approval_amount`, and `received_date` in payload samples and cURL documentation)
  - `src/app/(dashboard)/admin/api-urls/page.tsx` (Updated code snippets and JSON payload attributes table with `approval_amount` and `received_date`)
  - `PROJECT_KNOWLEDGE_BASE.md` (Updated Version to 2.9.7 and appended Section 15 changelog)
- **Summary:**
  - Expanded the external ingestion endpoint `GET /api/work-orders/add` to return available clients (`availableClients`: `[{ id, name, department }]`) alongside `availableWorkTypes`.
  - Added support and documentation for `approval_amount` (Approval Amount on receipt) and `received_date` (Received Date / Teams Ingestion date) for third-party integrations and external API callers.

### [2026-11-05] - Version 2.9.6: Client-Specific LLC Discount Rates & Discounted Approval Amount (Preservation)
- **Author / Agent:** Gemini 3.8 Flash / Antigravity IDE
- **Files Affected:**
  - `src/lib/db.ts` (Added `llc_client_discounts` table with indexes and `UNIQUE(llc_id, client_id)` constraint; added `LlcClientDiscount` type and helper functions `getLlcClientDiscounts`, `getClientDiscountForLlc`, `setLlcClientDiscounts`)
  - `src/app/api/llcs/route.ts` (Attached `client_discounts` array to each LLC in `GET`; supported inserting client discounts in `POST`)
  - `src/app/api/llcs/[id]/route.ts` (PUT handler: accepts `client_discounts: [{ client_id, discount_rate }]`, validates 0–100%, and updates `llc_client_discounts`)
  - `src/app/api/work-orders/[id]/route.ts` (Looked up client-specific discount for `(workOrder.llc_id, workOrder.client_id)` from `llc_client_discounts`; calculated `discounted_approval_amount` on the fly for Preservation work orders)
  - `src/app/(dashboard)/admin/llcs/page.tsx` (Added Client Discount Rates management section to Modify LLC modal allowing adding/editing/removing client discounts with percentage inputs; displayed client-specific discount badges `🏷️ {client_name}: {rate}%` on LLC cards)
  - `src/app/(dashboard)/work-orders/[id]/page.tsx` (Updated Discounted Approval KPI card and info panel row to display client-specific discount rate and client name: e.g. `After 30% MCS discount on Expert`)
  - `scripts/test-preservation-client-discounts.cjs` (Added comprehensive test verifying client-specific discount mapping, independent rates per LLC, and correct discounted approval calculations)
  - `PROJECT_KNOWLEDGE_BASE.md` (Updated Version to 2.9.6, added `llc_client_discounts` to Section 6, and appended Section 15 changelog)
- **Summary:**
  - Addressed client-specific discount variation where different clients offer different discount rates to different LLCs (e.g., MCS offers 30% discount to Expert LLC and 25% discount to Prime LLC).
  - Stored discount mappings in `llc_client_discounts` linking `(llc_id, client_id) -> discount_rate`.
  - When viewing work orders in Preservation, the effective discount rate is resolved using the work order's specific `llc_id` and `client_id`, dynamically computing `discounted_approval_amount = invoice_amount * (1 - rate / 100)`.
  - Provided full administrative UI in `/admin/llcs` for HOD/Admins to configure and adjust discount rates for any client on any LLC.

### [2026-11-04] - Version 2.9.5: LLC Discount Rate → Discounted Approval Amount (Preservation)
- **Author / Agent:** Antigravity IDE
- **Files Affected:**
  - `src/lib/db.ts` (Safe migration: added `discount_rate REAL` column to `llcs` table via `PRAGMA table_info` guard)
  - `src/app/api/llcs/[id]/route.ts` (PUT handler: update `discount_rate` with 0–100 validation)
  - `src/app/api/llcs/route.ts` (POST handler: insert `discount_rate` on LLC creation)
  - `src/app/api/work-orders/[id]/route.ts` (GET handler: joins `l.discount_rate as llc_discount_rate`; computes `discounted_approval_amount` on the fly for non-RD WOs)
  - `src/app/(dashboard)/admin/llcs/page.tsx` (LLC type, `editDiscountRate` state, openEditModal initializer, fetch body, edit modal UI field, card display badge)
  - `src/app/(dashboard)/work-orders/[id]/page.tsx` (WorkOrder type extended; KPI financials grid card; info panel row — both Preservation-only)
  - `PROJECT_KNOWLEDGE_BASE.md` (Bumped version to 2.9.5, Changelog Section 15)
- **Summary:**
  - Added `discount_rate REAL` (nullable, 0–100%) column to the `llcs` table using a safe in-code migration.
  - Each LLC now has a single `discount_rate` percent that applies to all its Preservation work orders.
  - **Discounted Approval Amount** is computed on the fly: `invoice_amount * (1 - discount_rate / 100)`. It is **not stored** in `work_orders`.
  - The LLC admin page shows a "Client Discount Rate (%)" input in the edit modal (Preservation LLCs only), and a purple 🏷️ badge in the LLC table row when a discount is set.
  - The Work Order detail page shows a purple "Discounted Approval" KPI card in the financials grid and a "Discounted Approval Amt." row in the right info panel — both hidden for RD work orders or when no LLC discount is configured.

### [2026-11-04] - Version 2.9.4: Work Orders Status Filter localStorage Persistence & Modal Backdrop Lock
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:**
  - `src/app/(dashboard)/work-orders/page.tsx` (Status filter selections persisted to localStorage per department; restored on page revisit; URL params still take priority over saved state)
  - `src/app/(dashboard)/work-orders/[id]/page.tsx` (Removed `onClick` backdrop-dismiss handler from all 21 `modal-overlay` divs — modals now only close via their Cancel/Close/Done buttons)
  - `src/app/components/AddressHistoryModal.tsx` (Removed `onClick={e => { if (e.target === e.currentTarget) onClose(); }}` from modal-overlay wrapper — modal now only closes via header ✕ button or footer Done button)
  - `PROJECT_KNOWLEDGE_BASE.md` (Updated Version to 2.9.4, Changelog Section 15)
- **Summary:**
  1. *Status Filter Persistence:* The Work Orders list page now stores the selected `statusFilters` array in `localStorage` under the key `wo_status_filters_{DEPARTMENT}`, scoped per department (Preservation, RD, Commercial each have independent memory). When navigating away and returning to `/work-orders`, the last selected status chips are automatically restored. If a `?status=` URL param is present (e.g. dashboard click-through), it takes priority over the saved state. Clearing all chips (clicking "All" or the ✕ indicator button) also clears the saved state.
  2. *Modal Backdrop Lock:* All modals across the Work Order detail page (`/work-orders/[id]`) and the Address History Modal (`AddressHistoryModal`) no longer close when clicking the dark backdrop overlay. They can only be dismissed via their explicit Cancel, Close (✕), or Done buttons. This prevents accidental data loss when users click outside a form modal mid-entry.

### [2026-11-04] - Version 2.9.3: Work Orders Multi-Select Status Filter & Open in New Tab
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:**
  - `src/app/(dashboard)/work-orders/page.tsx` (Multi-select status filter chips; open WO in new tab via `<Link>` on WO number)
  - `PROJECT_KNOWLEDGE_BASE.md` (Updated Version to 2.9.3, Changelog Section 15)
- **Summary:** Two UX improvements to the shared Work Orders list page (`/work-orders`):
  1. *Multi-Select Status Filter:* Changed `statusFilter` state from `string` to `statusFilters: string[]`. Clicking a chip toggles it on/off; clicking "All" clears all selections. Multiple statuses are sent to the API as a pipe-separated value (`status=A|B`), which the backend already supports. The selection persists across page changes (pagination) and is only reset when the user explicitly clicks "All" or the ✕ clear button on the status indicator pill. URL param `?status=X` on mount is parsed via `split('|')` for dashboard click-through compatibility. Active filter indicator shows the single status name or "N selected" for multiple.
  2. *Open WO in New Tab:* The WO Number cell in each table row is now a `<Link href="/work-orders/{id}">` component, enabling native browser new-tab behavior (Ctrl+click / middle-click / right-click → Open in new tab). The row-level `onClick` skips navigation when a child `<a>` or `<button>` is clicked (e.g., the address history button which still uses `stopPropagation`). Works across Preservation, RD, and Commercial departments without behavioral regressions.

### [2026-11-04] - Version 2.9.2: Preservation BDO Permissions & Restrictions (Payment Requests & Phone Sell Isolation, Manual Contractor Payment Edit)
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:**
  - `src/app/(dashboard)/layout.tsx` (Hidden `Payment Requests` navigation link in Preservation sidebar menu for BDO users)
  - `src/app/(dashboard)/payments/page.tsx` (Rendered access restriction card for BDO users informing them that payment requests are restricted in Preservation)
  - `src/app/(dashboard)/work-orders/[id]/page.tsx` (Preservation BDO adjustments: hidden `💳 Request Payment` quick action button and entire `Payment Requests & Disbursals` card; hidden `📱 Phone Sell` quick action button, `+ Record Phone Sell` card header button, and item deletion `✕` buttons while preserving read-only view of phone sell records; enabled manual Contractor Payment editing for BDO in financials modal with "BDO Edit" badge, explanatory helper text, and mandatory comment validation)
  - `src/app/api/work-orders/[id]/route.ts` (Omitted `payment_requests` in `GET` for BDO in Preservation while preserving `phone_sells`; permitted BDO manual Contractor Payment updates in `update_preservation_financials` and `submit`/`resubmit` with mandatory comment audit logging to `contractor_payment_manual_comment`, `wo_history`, and `wo_comments`)
  - `src/app/api/work-orders/[id]/phone-sells/route.ts` (Enforced HTTP 403 Forbidden on `POST` and `DELETE` for BDO users in Preservation while preserving `GET` to view records)
  - `src/app/api/payments/route.ts` (Returned empty array on `GET` and HTTP 403 Forbidden on `POST` for BDO users in Preservation)
  - `src/app/api/payments/[id]/route.ts` & `src/app/api/payments/batch/route.ts` (Enforced HTTP 403 Forbidden for BDO users)
  - `scripts/test-preservation-bdo-permissions.cjs` (Added comprehensive automated regression tests for BDO phone sell viewing, payment request isolation, and manual contractor payment editing with comments)
  - `PROJECT_KNOWLEDGE_BASE.md` (Updated Version to 2.9.2, Section 7 RBAC Matrix & Notes, Section 10 H/I Workflows, and Section 15 Changelog)
- **Summary:** Implemented all Preservation-only BDO permissions and restrictions:
  1. *Payment Requests Isolation:* BDOs in Preservation cannot see the payment requests queue, sidebar navigation link, quick action buttons, or work order cards. BDOs cannot create, review, or disburse payment requests.
  2. *Phone Sell Options vs Records:* BDOs in Preservation cannot see or use options to record or delete phone sells (`+ Record Phone Sell` button, `📱 Phone Sell` action button, deletion `✕` buttons, and modal are hidden and API-blocked). BDOs can view the existing phone sell records (descriptions, SELL badges, amounts, receipt links, notes, and timestamps).
  3. *Manual Contractor Payment Editing by BDO:* In Preservation, BDOs can edit contractor payment manually in the financials modal (as well as during submission). A mandatory explanatory comment is enforced and saved to `contractor_payment_manual_comment` and the audit log (`wo_history` and `wo_comments`).

### [2026-11-02] - Version 2.9.1: Multi-Department Light Mode Contrast & Surface Refinement
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:**
  - `src/app/globals.css` (Refined `--tint-*` surface tokens for Light Mode: elevated `--tint-bg: #ffffff`, `--tint-border: #e2e8f0`, `--tint-badge-bg: #f1f5f9`, `--tint-badge-color: #475569`, and `--tint-card-shadow: 0 1px 3px rgba(15,23,42,0.06)`; eliminated muddy dark gray rgba slabs)
  - `src/components/ResidentialDevDashboard.tsx` (Converted 6-Stage Pipeline Board and view mode tabs bar from dark rgba to theme tokens; fixed active/inactive stage buttons, active approval tab, white text contrast on light badge pills, and approvals review cards)
  - `src/components/CommercialDashboard.tsx` (Updated 5-stage commercial lifecycle tabs, stage count badge pills, and visual progress bar step cards to use high-contrast text colors and clean surface borders)
  - `src/components/RdPipelineTracker.tsx` (Replaced hardcoded `rgba(0,0,0,0.25)` in stage progress bar, contractor cards, and receipt upload dropzone with `--tint-bg` and `--tint-border`; restored `#fff` contractor names to `var(--text-primary)`)
  - `src/app/(dashboard)/dashboard/page.tsx` (Updated Ready to Assign and Awaiting Start queue count tags to semantic theme variables)
  - `src/app/(dashboard)/reports/daily/page.tsx` (Updated BDO status category filter pills container, category count badges, Unassigned Queue tag, and status cards to theme tokens)
  - `src/app/(dashboard)/work-orders/page.tsx` (Updated active filter pills for LLC, Address, Status, and Work Type to semantic status backgrounds and `var(--text-primary)`)
  - `src/app/(dashboard)/payments/page.tsx` (Converted Accounting Review summary box and email logs badge to theme variables)
  - `src/app/(dashboard)/admin/departments/page.tsx` (Updated HOD badge, isolated division tag, and department workflow columns)
  - `src/app/(dashboard)/admin/clients/page.tsx` (Updated client representative strip backgrounds)
- **Summary:** Completely eliminated muddy and unstyled dark-gray container slabs in Light Mode across all three departments (Residential Development, Commercial, Preservation) and reporting modules:
  1. *Clean Elevated Surfaces:* Replaced muddy gray toolbar/tab backgrounds with crisp white elevated card surfaces (`--tint-bg: #ffffff`) and slate borders (`--border-secondary: #e2e8f0`) with soft shadows.
  2. *Badge & Text Contrast:* Fixed invisible white-on-light-gray badge text by pairing `--tint-badge-bg` with `--tint-badge-color: #475569` for inactive tabs, and vibrant solid backgrounds with crisp white text for active tabs.
  3. *Consistent Visual Polish:* Harmonized filter bars, pipeline trackers, and review cards so every department feels unified, executive, and state-of-the-art in both Dark and Light themes.

### [2026-10-31] - Version 2.9.0: Project-Wide Dark & Light Mode Theme Switching
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:**
  - `src/app/globals.css` (Added complete executive slate light mode design system tokens under `[data-theme="light"], .theme-light`, including `--bg-primary: #f8fafc`, `--bg-secondary: #ffffff`, `--bg-card: #ffffff`, `--text-primary: #0f172a`, borders, shadows, high-contrast status badge tints, and `.theme-toggle-*` utility styles; strict Vanilla CSS, no Tailwind)
  - `src/contexts/ThemeContext.tsx` (Created React Theme context providing `theme: 'dark' | 'light'`, `toggleTheme()`, and `setTheme()`; automatically synchronizes with `localStorage.getItem('winbdo_theme')`, toggles root `data-theme` and `theme-light` class, synchronizes across browser tabs via `storage` event, and updates `<meta name="theme-color">`)
  - `src/components/ThemeToggle.tsx` (Created modular theme switcher supporting `variant="pill"` (`[ 🌙 Dark | ☀️ Light ]`) and `variant="compact"` with micro-animations and hydration mismatch prevention)
  - `src/app/layout.tsx` (Injected synchronous anti-FOUC script in `<head>` to read `localStorage` and apply `data-theme` before initial paint; wrapped root in `ThemeProvider` with `suppressHydrationWarning`)
  - `src/app/(dashboard)/layout.tsx` (Embedded `ThemeToggle` pill in the desktop sidebar footer right above the user profile, and compact `ThemeToggle` in the mobile topbar)
  - `src/app/login/page.tsx` (Embedded `ThemeToggle` pill in the top-right corner of the login portal so users can choose their theme before signing in; converted hardcoded dark tab containers to theme CSS variables)
  - `src/components/DepartmentSwitcher.tsx` (Replaced hardcoded white/black opacity backgrounds with theme CSS variables)
  - `src/app/(dashboard)/payments/page.tsx`, `src/components/ResidentialDevDashboard.tsx`, `src/components/CommercialDashboard.tsx`, `src/app/(dashboard)/work-orders/[id]/page.tsx` (Replaced hardcoded `#fff` text with `var(--text-primary)` to ensure readability across dark and light themes)
- **Summary:** Delivered project-wide Dark and Light mode theme switching:
  1. *Executive Slate Light Mode Palette:* Crafted a high-contrast executive theme with `#f8fafc` background, `#ffffff` cards/sidebar/modals, `#0f172a` primary text, `#cbd5e1` borders, and tuned status badge tints (`#dbeafe`, `#fef3c7`, `#fee2e2`, `#dcfce7`).
  2. *Zero-Flash (Anti-FOUC) Loading:* Injected early synchronous execution script in `<head>` ensuring light mode users experience instantaneous rendered light styles without any dark mode flicker on reload.
  3. *Seamless Access Across the App:* Theme controls are placed in the desktop sidebar footer, the mobile navigation topbar, and the login page top-right corner.
  4. *Tab Synchronization & Persistence:* Selected theme is saved to `localStorage('winbdo_theme')` and instantly broadcasts across multiple open browser tabs.
  5. *Zero Tailwind:* Fully adheres to the strict Vanilla CSS token architecture in `globals.css`.

### [2026-10-31] - Version 2.8.2: True Point-in-Time Historical Status Reconstruction in Daily Operations Reporting
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:**
  - `src/app/api/reports/daily/route.ts` (Replaced live-status table queries with `daily_work_orders` Common Table Expression that reconstructs the exact point-in-time historical status for every work order as of the chosen `targetDate` using `wo_history` chronological audit transitions; applied historical status across all 6 core metrics, 15 BDO pipeline status counts, and work orders table results)
  - `scripts/test-historical-daily-reporting.cjs` (Added automated test verification proving that a work order in `Pending RFO` on the 25th-28th evaluates as `Pending RFO` on those dates, and transitions to `Need to Assign` on the 29th/30th upon RFO completion)
- **Summary:** Implemented true point-in-time status reconstruction for daily reporting:
  1. *Historical Status Reconstruction:* Instead of querying the present-day mutable `work_orders.status`, the API dynamically determines the effective status as of the end of the selected day by finding the latest `h.new_status` in `wo_history` on or before `targetDate` (US Eastern Time), excluding payment request actions.
  2. *Exact Progression over Time:* Selecting past dates (e.g. October 25th to 28th) accurately reveals work orders in `Pending RFO` before they were marked RFO, and reflects their progression to `Need to Assign` or `Not in Action` as transitions occurred on subsequent days.
  3. *Consistent Metric & Filter Alignment:* `Total Non Submitted`, `Total Non RFO WO`, `Total Issue`, the 15 BDO status counts, and the work orders table all evaluate against the reconstructed point-in-time status.

### [2026-10-30] - Version 2.8.1: Daily Operations Reporting — Categorized BDO Status Breakdown & Pipeline Filters
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:**
  - `src/app/api/reports/daily/route.ts` (Added BDO status counts query for all 15 transition options across Submission, Follow Up, General Progress, and In-Field; added category group total calculations; added `metricFilter` support for `status:<status>` and `status_group:<group>`)
  - `src/app/(dashboard)/reports/daily/page.tsx` (Rendered categorized BDO Assigned Status Pipeline Breakdown below the 6 primary KPI cards; added category tab filter pills; added collapse/expand toggle; added active status selection glows and checkmarks; enhanced toolbar filter chip; integrated status breakdowns into Excel export summary sheet)
  - `scripts/test-daily-bdo-statuses.cjs` (Added automated test verification script for BDO status counts, group totals, and filter queries)
- **Summary:** Added the complete suite of BDO status options to Daily Operations Reporting organized into 4 clean, non-messy categories:
  1. *Submission & Approvals (7 statuses):* `Submitted`, `Re-Submitted`, `Completion, Submitted Only`, `TETP`, `Waiting For Conjunction`, `No Charge in V360`, `Vendor Submitted, Holding Contractor Invoice`.
  2. *Follow Up (3 statuses):* `Saved & Follow Up`, `Completion, Submitted, and Followup`, `Follow Up`.
  3. *General Progress (3 statuses):* `In Progress`, `Not in Action`, `RTV`.
  4. *In-Field Workflow (2 statuses):* `In field Submission`, `In field Submitted`.
  5. *Clean Executive Layout:* Avoided dashboard clutter with 4 structured category panels, category tab filters (`All (15)`, `Submission & Approvals`, `Follow Up`, `General Progress`, `In-Field`), a collapse/expand toggle, and muted zero-count numbers so active statuses with work orders stand out clearly.
  6. *Interactive Filtering:* Clicking any mini status card or category group filter instantly filters the work order table below and displays an active filter tag with one-click clear.

### [2026-10-30] - Version 2.8.0: Preservation Due Date Lifecycle, Client Representatives, RFO Separation, Financials & Timezone Standardization
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:**
  - `src/lib/db.ts` (Runtime migrations: `work_orders.initial_due_date`, `ecd_date`, `ecd_comment`, `material_cost`, `contractor_payment_manual_comment`; `client_representatives` table and queries)
  - `src/lib/timezone.ts` (Added `getUtcMinus5DateTimeStr()`)
  - `src/lib/azureTeams.ts` (Standardized Teams ingestion timestamps to US Eastern Time UTC-5, `rfo_date = NULL`, `initial_due_date = due_date`)
  - `src/app/api/clients/[id]/representatives/route.ts` (Client representatives CRUD endpoints for CRO and Management)
  - `src/app/api/payments/[id]/route.ts` (Auto-increments `work_orders.contractor_payment` upon payment request approval/disbursal with audit trail)
  - `src/app/api/work-orders/[id]/phone-sells/route.ts` (Auto-increments `work_orders.material_cost` upon Phone Sell additions)
  - `src/app/api/work-orders/[id]/route.ts` (Enforced ECD date update with mandatory comment; restricted manual contractor payment edit to HOD/Manager with mandatory comment; mark RFO timestamp in US Time; Client Representatives attached)
  - `src/app/api/work-orders/route.ts` (Stored initial due date and material cost in US Eastern Time)
  - `src/app/api/reports/daily/route.ts`, `src/app/api/reports/pp/route.ts` (Eliminated US Eastern Time vs UTC date discrepancies)
  - `src/app/(dashboard)/work-orders/new/page.tsx`, `src/app/(dashboard)/work-orders/page.tsx` (Initial Client Due Date & ECD badge; Client Invoice Amount (After Discount))
  - `src/app/(dashboard)/work-orders/[id]/page.tsx` (Client Representatives Card & adder modal; Teams Received Date vs CRO RFO Date separation; ECD Approved Date display & edit modal; Financials with Material Cost, Total Expense, and role-restricted manual Contractor Payment)
  - `src/app/(dashboard)/admin/clients/page.tsx` (Client Representative management modal)
- **Summary:** Delivered all 7 core Preservation requirements:
  1. *Initial Client Due Date vs ECD Approved Date:* Initial due date is permanently preserved as `initial_due_date`. Updates to due date require client permission and are saved as `ecd_date` with a mandatory explanation comment (`ecd_comment`). Once set, only the ECD Approved Date displays as active.
  2. *Client Representative Info:* CROs and management can add, view, and manage multiple contact representatives per client with name, title, phone, email, and notes.
  3. *RFO Date (Teams Received) Separation:* Separated `Teams Received Date` from `RFO Date`. Teams WOs ingest with `rfo_date = NULL` (`Pending CRO RFO`). `rfo_date` is strictly stamped when a CRO marks the WO as RFO.
  4. *Client Invoice Amount (After Discount):* Relabeled all references, tables, modals, and error messages to reflect "Client Invoice Amount (After Discount)".
  5. *Contractor Payment via Payment Requests & Total Expense:* Contractor payments are auto-updated when payment requests are approved by Accounts & Compliance. Added `material_cost` (including Phone Sells). `Total Expense = Contractor Payment + Material Cost`.
  6. *US Time (UTC-05:00 Eastern Time) Standardization:* Eliminated date discrepancies between Teams message ingestion and daily/P&P reports by enforcing US Eastern Time (`getUtcMinus5DateTimeStr()`).
  7. *HOD & Manager Manual Contractor Payment Permissions:* Manual contractor payment edits are strictly restricted to HOD and Manager roles with a mandatory explanatory comment. BDOs and CROs are blocked with 403 Forbidden.

### [2026-10-27] - Recover Payment Forms from Missing or Expired Login Sessions
- **Author / Agent:** Codex
- **Files Affected:** `src/components/PaymentSessionRecovery.tsx`, `src/components/RdPipelineTracker.tsx`, `src/app/(dashboard)/work-orders/[id]/page.tsx`, `scripts/test-payment-session.cjs`, `PROJECT_KNOWLEDGE_BASE.md`.
- **Summary:** Replaced the generic payment-request Unauthorized toast with inline sign-in recovery in both payment entry points. Keeps the draft in the open form, verifies the same account before re-enabling submission, and requires explicit retry to avoid automatic duplicate payments. Added authentication/payment regression checks using real JWT verification, middleware, and isolated SQLite. The reported browser session's rejection cause is unconfirmed; no role permissions or session lifetimes were changed.

### [2026-10-27] - Fix Undefined Contractor Name During Residential Assignment
- **Author / Agent:** Codex
- **Files Affected:** `src/lib/woContractors.ts`, `src/lib/db.ts`, `src/app/api/work-orders/[id]/contractors/route.ts`, `src/app/api/work-orders/[id]/route.ts`, `scripts/test-wo-contractors.cjs`, `PROJECT_KNOWLEDGE_BASE.md`.
- **Summary:** Reproduced `Cannot read properties of undefined (reading 'trim')` when UI contractor aliases reached persistence/pipeline code expecting `name`. Added shared payload normalization across assignment and scheduling entry points, validated the full assignment list before replacement, and returned clear HTTP 400 errors for invalid input. Added six isolated SQLite/API regression checks covering saved/manual crews, scheduling, legacy vendor assignment, and preservation of existing assignments on invalid requests.

### [2026-10-27] - CRO Financial Correction Requests for Closed Residential Work Orders
- **Author / Agent:** Codex
- **Files Affected:** `src/lib/db.ts`, `src/lib/rdFinancialEditTypes.ts`, `src/lib/rdFinancialEdits.ts`, `src/app/api/rd/financial-edits/route.ts`, `src/app/api/dashboard/route.ts`, `src/components/RdFinancialEditRequests.tsx`, `src/components/RdPipelineTracker.tsx`, `src/components/ResidentialDevDashboard.tsx`, `scripts/test-rd-financial-edits.cjs`, `PROJECT_KNOWLEDGE_BASE.md`.
- **Summary:** Added a persistent request/review workflow for CRO corrections to Contractor Payment and Approval Amount after Residential closure. HOD/Manager approval applies the exact requested amount atomically with audit history; rejection/withdrawal preserves the existing amount. Added department/assignment permissions, input validation, duplicate and stale-request guards, closed-WO request/history UI, and integration into dashboard approval counts and review queue. Added isolated database/API regression coverage.

### [2026-10-26] - Restore Saved Contractor Selection in the Residential Assigned Stage
- **Author / Agent:** Codex
- **Files Affected:** `src/components/RdPipelineTracker.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Replaced name-only autocomplete with an explicit saved-contractor selector and separate manual entry. Scoped roster loading to Residential, added ID-based selection and duplicate prevention, and loaded existing assignments when opening dashboard cards. Contractor edits now wait for successful persistence and report load/save failures instead of silently hiding them.

### [2026-10-25] - Version 2.7.0: Residential Child Work Orders Architecture & Phone Sell Receipt Uploads (Sell Only)
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:**
  - `src/lib/db.ts` (Added runtime schema migrations for `work_orders.parent_wo_id`, `work_orders.child_scope`, `wo_phone_sells.receipt_filename`, index `idx_wo_parent_id`; added helper functions `getChildWorkOrders`, `getParentWorkOrder`, `getNextChildWoNumber`, `getProjectFinancials`; enforced `transaction_type = 'sell'`)
  - `src/app/api/upload/route.ts` (New multipart file upload endpoint supporting PDF and images up to 25MB stored at `public/uploads/receipts/`)
  - `src/app/api/work-orders/[id]/phone-sells/route.ts` (Enforced Sell-only transaction type, supported `receipt_url` and `receipt_filename`, added query param fallback for delete)
  - `src/app/api/work-orders/[id]/children/route.ts` (New child work orders endpoint for fetching child tree, auto-generating child numbers, and creating sub-scope child work orders)
  - `src/app/api/work-orders/route.ts` & `src/app/api/work-orders/[id]/route.ts` (Joined parent work order numbers, computed child counts, attached child work orders and project-level financial rollups)
  - `src/components/RdPipelineTracker.tsx` (Enforced "Record Phone Sell" UI with receipt file uploader supporting PDF & images, added `👶 + Child WO` button, Master Project hierarchy banner, Child Work Orders table with active child warnings on parent closure, and Child Creation modal)
  - `src/app/(dashboard)/work-orders/[id]/page.tsx` (Added `👶 + Create Child WO` quick action, Master Project banner, Residential Project Hierarchy & Child Work Orders card with project-wide financial rollup metrics, and Phone Sell receipt upload with PDF/image view link)
  - `src/components/ResidentialDevDashboard.tsx` (Added `↳ Child` badge and `📁 X children` count chips across Kanban and Stage List views)
  - `src/app/(dashboard)/work-orders/page.tsx` (Added child count badge and parent reference in the main work orders table)
- **Summary:**
  1. *Phone Sell Restriction (Sell Only):* Removed the BUY option across UI modals, types, and backend validation. All phone transactions are now strictly recorded as Phone Sells (`transaction_type = 'sell'`).
  2. *Receipt Upload for Phone Sells (PDF & Images):* Added multipart file upload support via `/api/upload` allowing CROs and team members to upload receipts in PDF or image formats (up to 25MB). Uploaded receipts are previewable directly via "📄 View Receipt" links.
  3. *Residential Child Work Orders Hierarchy:* Enabled granular scope breakdown under master work orders in Residential Development.
  4. *Automatic Data & Address Inheritance:* Child work orders automatically inherit the parent property address, client, LLC, and resident contact information, with auto-incremented numbering (`WO-xxx-C1`, `C2`, etc.).
  5. *Independent 6-Stage RD Pipeline:* Each child work order runs its own independent 6-stage lifecycle (`Imported` through `Closed`) with assigned trades, contractor, budget, and due date.
  6. *Project-Wide Financial Rollup:* Aggregates parent and child budgets, client invoices, contractor costs, phone sell revenues, net margin, and margin percentage.
  7. *Parent Closure Protection:* Alerts users if a parent work order reaches RFO or Closed while child work orders remain uncompleted.

### [2026-10-24] - Version 2.6.1: Multi-Department LLC Isolation & Distinct Residential Communication Integrations / KPIs
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:**
  - `src/lib/db.ts` (`getQuoPhoneNumbers`, `getQuoAccounts`, `getGmailAccounts`, `getCroLlcs` department scoping; seeded 12 distinct Quo phone lines and 8 Gmail dispatch inboxes for Residential Development LLCs)
  - `src/lib/quo.ts`, `src/lib/gmail.ts` (Department scoping in `syncQuoMetrics` and `syncGmailMetrics`)
  - `src/app/api/kpi/communications/route.ts` (Strict department scoping for permitted LLCs, phone lines, mailboxes, timeline, and daily statistics)
  - `src/app/api/kpi/communications/sync/route.ts` (Department-aware live sync execution)
  - `src/app/api/admin/communications/route.ts` (Department filtering for admin LLC lists, Quo lines, and Gmail mailboxes)
  - `src/app/(dashboard)/communications/page.tsx` (Dynamic department badge, department selector query params, LLC dropdown auto-reset upon department switch)
  - `src/app/(dashboard)/admin/communications/page.tsx` (Department scope selector bar, department-isolated modals, multi-department sync actions)
  - `src/components/CommunicationKpis.tsx` (Department context integration, department badge, scoped metrics query, auto-reset filters)
  - `src/components/RdPipelineTracker.tsx`, `src/app/(dashboard)/work-orders/[id]/page.tsx`, `src/app/(dashboard)/payments/page.tsx` (Clarified payment queue state `QUEUED` - notification emails only dispatch when requests are processed from the queue)
- **Summary:** Enforced strict multi-department architectural isolation for operating companies (LLCs) and communication integrations:
  1. *Distinct LLC Records per Department:* Operating companies running in multiple departments maintain independent records (`UNIQUE(name, department)` in `llcs`), access permissions, teams, and data.
  2. *Dedicated Residential Phone Lines & Mailboxes:* Residential Development operates 12 distinct Quo phone lines and 8 dedicated Gmail dispatch mailboxes, preventing any cross-contamination with Preservation (29 lines, 7 inboxes) or Commercial.
  3. *Department-Aware Analytics & Dashboard Widgets:* Communications KPI reports, timeline graphs, and dashboard widgets strictly isolate metrics by the active department scope.
  4. *Payment Request Email Timing Guarantee:* Clarified that payment request creation strictly records status as `QUEUED`; emails to LLC investors and Account & Compliance are dispatched exclusively when requests are approved/paid from the centralized Payment Queue (`/payments`).

### [2026-11-03] - Preservation Department: Interactive Leaflet Map & Crew Proximity Locator Engine with Strict LLC Scoping
- **Author / Agent:** Antigravity AI
- **Files Affected:**
  - `src/lib/db.ts` (Added `latitude` and `longitude` columns to `preservation_contractors`, updated helpers `addPreservationContractor`, `updatePreservationContractor`)
  - `src/lib/geocoding.ts` (Built geocoding engine with OSM Nominatim API, offline US city/state centroid fallback dictionary, Haversine geodesic distance calculation, and drive-time estimation)
  - `src/app/api/preservation/contractors/geocode/route.ts` (New API endpoint for address geocoding and real-time proximity lookups)
  - `src/app/api/preservation/contractors/route.ts` & `[id]/route.ts` (Automatic address geocoding on contractor onboarding and edit)
  - `src/components/PreservationCrewsMap.tsx` (Interactive Leaflet map component with CartoDB/OSM tiles, custom HTML pins, popup cards, target property search, and Haversine proximity ranking drawer)
  - `src/app/(dashboard)/preservation/contractors/page.tsx` (Integrated Map View switcher, quick header button, and "📍 Map" crew locator buttons)
  - `PROJECT_KNOWLEDGE_BASE.md` (Updated schema Section 6 and Changelog Section 15)
- **Summary:**
  1. *Interactive Leaflet Map (Free & Open-Source):* Added a high-performance Leaflet.js map with CartoDB Dark Matter / Positron and OpenStreetMap tiles. Displays glowing pins for every crew with an address, complete with rich popups showing crew name, LLC badge, status, clickable phone, and full address.
  2. *Strict LLC Isolation on Map:* The map is strictly LLC-bound. CROs only see markers/pins for their assigned LLCs (`llc_cro_assignments` or `cro_team_members`). Unassigned LLC crews are never exposed or rendered. HOD and Managers retain full visibility across all Preservation LLCs with an on-map LLC filter dropdown.
  3. *Proximity Distance Engine:* Users can enter any work order or property address to immediately locate the closest crew. Calculates exact Haversine distance in miles and estimated driving time, draws a dashed route line to the #1 closest crew, and presents a ranked proximity drawer with one-click "Pan to Crew" actions.

### [2026-11-03] - Preservation Department: Contractor & Crew Onboarding with LLC Binding, Strict CRO Isolation & Vendor Packet PDF Agreements
- **Author / Agent:** Antigravity AI
- **Files Affected:**
  - `src/lib/db.ts` (Added `preservation_contractors` table with `idx_pres_contractors_llc`, helper functions `getCroAssignedLlcIds`, `getPreservationContractors`, `getPreservationContractorById`, `addPreservationContractor`, `updatePreservationContractor`, `deletePreservationContractor`)
  - `src/app/api/preservation/contractors/route.ts` (API for listing and onboarding Preservation contractors/crews with LLC validation, role-based isolation, and optional PDF upload)
  - `src/app/api/preservation/contractors/[id]/route.ts` (Individual contractor retrieval, patching, vendor packet updates/removals, and deletion)
  - `src/app/(dashboard)/preservation/contractors/page.tsx` (Dashboard page with KPI summary cards, search & LLC/status filters, card/table view toggles, onboarding modal, edit modal, vendor packet PDF attachment modal)
  - `src/app/(dashboard)/layout.tsx` (Added "Contractors & Crews" navigation item under Preservation menu for HOD, Manager, Super Admin, and CRO)
  - `PROJECT_KNOWLEDGE_BASE.md` (Updated database schema Section 6 and Changelog Section 15)
- **Summary:**
  1. *Preservation Contractor / Crew Onboarding:* Enabled HOD, Manager, and CROs to onboard field contractors/crews with Name, Phone, Operating Address, Status, and Notes.
  2. *Strict LLC Isolation:* Every contractor/crew is strictly bound to a single LLC entity (`llc_id`). CROs can only view and onboard crews for the LLCs assigned to them (`llc_cro_assignments` or `cro_team_members`). CROs cannot view other LLCs' crews. HOD and Managers retain global visibility across all Preservation LLCs.
  3. *Vendor Packet PDF Agreements:* Added optional Vendor Packet agreement PDF upload during onboarding or attached later. Direct actions to view the signed agreement in a new tab, replace it with an updated file, or attach a missing agreement.

### [2026-11-02] - Residential Development Reports: Total Profit KPI, Interactive Time-Series Line Charts per LLC & LLC Compliance Documents Repository
- **Author / Agent:** Antigravity AI
- **Files Affected:**
  - `src/lib/db.ts` (Added `llc_documents` table with `idx_llc_docs_llc_id`, helper functions `getLlcDocuments`, `addLlcDocument`, `deleteLlcDocument`)
  - `src/app/api/llcs/[id]/documents/route.ts` (New API for listing, uploading, and deleting LLC compliance documents with 50MB file validation)
  - `src/app/api/llcs/route.ts` (Added `document_count` subquery in LLC listing)
  - `src/app/api/reports/route.ts` (Added `total_profit_amount`, `total_expense_amount`, per-LLC profit & document counts, plus `monthlyTimeline` and `dailyTimeline` time-series aggregations)
  - `src/components/LlcDocumentsModal.tsx` (New modal component for viewing, uploading, and managing compliance files such as Good Standing certificates, W-9s, COIs, licenses)
  - `src/components/LlcTimeLineCharts.tsx` (New interactive SVG line charts component supporting monthly span, single month focus with daily breakdown, custom date range, LLC legend toggling, and interactive scrubber tooltips)
  - `src/app/(dashboard)/admin/llcs/page.tsx` (Added Docs button with live document counts and compliance modal)
  - `src/app/(dashboard)/reports/page.tsx` (Added Total Profit KPI card, integrated `LlcTimeLineCharts` for All LLCs, Net Profit column and Docs button in LLC pipeline, profit in Excel/CSV exports)
  - `PROJECT_KNOWLEDGE_BASE.md` (Updated schema Section 6, API directory Section 7, and Changelog Section 15)
- **Summary:**
  1. *Total Profit KPI Card:* Added a Total Profit card in RD Reports summary KPIs showing net profit, margin percentage, and expense subtotals calculated from client invoices minus contractor payments and materials.
  2. *Two Interactive Time-Series LLC Line Charts:* Replaced static bars with dynamic SVG Line Charts for "Total Invoice Amount per LLC" and "Total Profit per LLC" over time. Initially displays a multi-month trend span (e.g. June, July, August, September, October, November) with dedicated controls for a Single Month Focus (with daily breakdown) or Custom Date Range. Supports interactive LLC legend visibility toggling, data dot inspection, and vertical cursor scrubbers.
  3. *LLC Compliance Documents Repository:* Built full-stack compliance management for LLCs. Managers can upload and archive Certificates of Good Standing, Articles of Organization, W-9 forms, Insurance COIs, State Contractor Licenses, and Operating Agreements directly from the RD Reports LLC Pipeline and LLC Admin pages.

### [2026-11-03] - Preservation Contractor Onboarding, LLC-Scoped Map & OSRM Road Distance Routing
- **Author / Agent:** Antigravity IDE
- **Files Affected:**
  - `src/lib/db.ts` (Preservation contractor database schema, LLC-scoped query functions `getPreservationContractors`, `createPreservationContractor`, `updatePreservationContractor`)
  - `src/lib/geocoding.ts` (Nominatim geocoding with local US fallback cache, `haversineDistanceMiles`, OSRM `fetchRoadRoute` highway turn-by-turn geometry, OSRM `fetchRoadDistancesMatrix` batch distance calculation)
  - `src/app/api/preservation/contractors/route.ts` (LLC-scoped contractor onboarding and listing for HOD, Manager, and assigned CROs)
  - `src/app/api/preservation/contractors/geocode/route.ts` (Address resolution endpoint for work orders and contractors)
  - `src/app/api/preservation/contractors/route-distance/route.ts` (Server endpoint returning road matrix and turn-by-turn highway coordinates via OSRM)
  - `src/components/PreservationCrewsMap.tsx` (Interactive Leaflet map with basemap switcher [OSM, Esri Dark, Street Map, Satellite], crew pins, target pin, ranked drawer showing both actual road driving distance `🚗 ... mi driving` and straight-line radius `🎯 ... mi straight radius`, road driving duration `⏱️ ... road drive`, and dynamic turn-by-turn highway polyline)
  - `src/app/(dashboard)/preservation/contractors/page.tsx` (Preservation Contractors & Crews management, onboarding modal, PDF vendor agreement upload, tabbed Map View)
- **Summary:**
  1. *Preservation Contractor Onboarding:* Added HOD, Manager, and CRO contractor onboarding bound strictly by LLC. Only assigned LLC CROs can view their contractors; HOD and Managers view all.
  2. *LLC-Scoped Leaflet Map:* Interactive crew pin visualization, multi-basemap switcher (OpenStreetMap, Dark Canvas, Satellite, Street Map) with zero Carto watermarks.
  3. *Actual Road Driving Distance (OSRM):* Replaced straight-line dashed approximation with real highway driving distances, real road durations, and turn-by-turn GeoJSON route polylines rendered along actual highways (e.g. I-45 from Dallas to Houston: 238.3 mi driving vs 224.8 mi radius). Displays both road distance and straight-line radius side-by-side in ranking cards and pin popups.
  4. *Leaflet Lifecycle Safeguards:* Patched Leaflet upstream bug where `_onZoomTransitionEnd` fires after map pane disposal during tab switching, unmount, or rapid filter updates (`can't access property "_leaflet_pos", el is undefined`), ensuring robust error-free transitions.

### [2026-10-24] - Version 2.6.0: Multi-Contractor, Visit Rescheduling, General Issue Tracking, Phone Sells, Onsite Jobs & Batch Payment System
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:**
  - `src/lib/db.ts` (Schema migrations, tables `wo_contractors`, `wo_visit_schedules`, `wo_phone_sells`, `payment_requests`, `email_logs`; column additions to `llcs`, `rd_contractors`, `work_orders`)
  - `src/lib/mailer.ts` (Single & batch email engine, LLC sender address mapping, HTML templates, email logging)
  - `src/app/api/payments/route.ts`, `src/app/api/payments/batch/route.ts`, `src/app/api/payments/[id]/route.ts` (Universal payment queue, batch dispatch, Accounts approval & disbursement)
  - `src/app/api/work-orders/[id]/contractors/route.ts` (Simultaneous multi-contractor assignment)
  - `src/app/api/work-orders/[id]/schedules/route.ts` (Multiple visit rescheduling & audit trail)
  - `src/app/api/work-orders/[id]/phone-sells/route.ts` (Field purchasing/sales ledger & receipts)
  - `src/app/api/work-orders/route.ts`, `src/app/api/work-orders/[id]/route.ts` (Accounts cross-dept read access, flag/resolve issue actions, onsite job toggles, client pay date updates, resident notes)
  - `src/app/api/llcs/route.ts`, `src/app/api/llcs/[id]/route.ts` (Investor/owner name, email, LLC sender email)
  - `src/app/api/rd/contractors/route.ts`, `src/app/api/rd/contractors/[id]/route.ts` (Preferred payment method & payment details)
  - `src/components/RdPipelineTracker.tsx` (Multi-contractor chips & adder, resident notes log, reschedule modal & timeline, issue alert banner & modals, phone sell recorder, onsite job toggle, expected/confirmed client pay date picker)
  - `src/app/(dashboard)/work-orders/[id]/page.tsx` (Accounts read-only audit mode badge, universal Quick Actions bar, Issue alert banner, Payment requests card with review/pay actions, Phone buy/sell card, Client pay date tracking)
  - `src/app/(dashboard)/payments/page.tsx` (Centralized Payment Queue & Batch Processor, KPI stats, multi-select batch bar, tabbed email logs, accounts review/disbursal modal)
  - `src/app/(dashboard)/admin/llcs/page.tsx` (Owner/Investor name, email, LLC sender email management)
  - `src/app/(dashboard)/rd/contractors/page.tsx` (Payment methods & details management)
  - `src/app/(dashboard)/layout.tsx` (Sidebar nav links for Payment Requests across Residential, Commercial, and Preservation)
- **Summary:** Delivered complete suite of multi-department financial compliance and field operational enhancements:
  1. *Residential Multi-Contractor Assignment:* Enabled concurrent multi-trade contractor assignment with trade designation chips.
  2. *Flexible Resident Notes:* Replaced rigid individual resident fields with a consolidated, running communication log.
  3. *Multiple Visit Rescheduling:* Implemented multi-reschedule support with required reasoning, reschedule counter, and full chronological audit logs.
  4. *Universal Project Issue Lifecycle:* Added pre-closing issue flagging with mandatory reasoning, prominent visual banner, and resolution reactivation with comments.
  5. *CRO Phone Buy/Sell Tracking:* Created field purchasing/sales ledger with receipt tracking for RD, Preservation, and Commercial.
  6. *Onsite Job Declaration & Queueing:* Enabled CRO onsite designation triggering payment requests and LLC owner notifications.
  7. *LLC Investor/Owner & Sender Email Integration:* Expanded LLC profiles with owner name/email and dedicated LLC system sender addresses.
  8. *Contractor Payment Profiles:* Added preferred payment methods and account details to contractor profiles with automatic auto-fill during payment requests.
  9. *Expected vs Confirmed Client Pay Dates:* Implemented pay date tracking with audit logging for CRO and Accounts roles.
  10. *Universal Pre-Closing Payment Requests:* Enabled Advance, Partial, and Final payment requests from any pre-closing stage.
  11. *Accounts Cross-Department Audit Access:* Permitted Account & Compliance role to view all company work orders across departments while restricting operational stage edits.
  12. *Single & Batch Dispatch Engine:* Automated single-item alerts and consolidated batch emails with itemized schedules sent to investors and Accounts.

### [2026-10-24] - Authoritative Knowledge Base Creation & Architectural Standardization
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:** `PROJECT_KNOWLEDGE_BASE.md`, `AGENTS.md`, `CLAUDE.md`, `.cursorrules`, `README.md`
- **Summary:** Created master comprehensive architectural knowledge base covering all domains, database models, multi-department structures, background daemons, and dos & don'ts. Synchronized agent rules across Cursor, Claude, and Antigravity environments to guarantee zero context-loss during model or IDE switches.

### [2026-10-20] - Residential Development Stage Rollback & Cancellation Approval Queues
- **Author:** WinOps Core Team
- **Files Affected:** `src/lib/db.ts`, `src/components/RdPipelineTracker.tsx`, `src/app/api/rd/stage-reverts/route.ts`
- **Summary:** Added `rd_stage_revert_requests` and `wo_cancellation_requests` tables. Implemented CRO rollback requests with HOD/Manager approval workflows.

### [2026-10-15] - Quo VOIP & Gmail Direct IMAP Integration
- **Author:** WinOps Core Team
- **Files Affected:** `src/lib/quo.ts`, `src/lib/gmail.ts`, `src/app/(dashboard)/communications/page.tsx`
- **Summary:** Built direct TLS socket IMAP email metrics extractor without external dependencies. Added Quo (OpenPhone) API client and daily stats aggregation per LLC.

### [2026-10-10] - Microsoft Teams Background Watcher & Auto-Recovery
- **Author:** WinOps Core Team
- **Files Affected:** `src/lib/teamsWatcherService.ts`, `src/lib/azureTeams.ts`, `src/instrumentation.ts`
- **Summary:** Implemented `teamsWatcherService` to continuously scan and recover missed or unparsed Teams messages within 24 hours.

### [2026-10-05] - Multi-Department Architecture Launch
- **Author:** WinOps Core Team
- **Files Affected:** `src/lib/db.ts`, `src/contexts/DepartmentContext.tsx`, `src/app/(dashboard)/layout.tsx`
- **Summary:** Extended platform beyond Preservation to include Residential Development (RD) and Commercial departments, with dedicated HOD accounts, permissions, and department switcher.

### [2026-11-06] - Fix Client Discount Rate Persistence in Preservation LLC Management
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:** `src/app/(dashboard)/admin/llcs/page.tsx`, `src/lib/db.ts`, `src/app/api/llcs/[id]/route.ts`, `src/app/api/llcs/route.ts`, `src/app/api/work-orders/[id]/route.ts`
- **Summary:** Fixed issue where adding a Client Discount Rate displayed a success message but disappeared upon refreshing the page:
  1. *Immediate Database Persistence:* Refactored `handleAddClientDiscount` in the LLC edit modal to immediately persist newly added client discounts to the backend (`PUT /api/llcs/${editLlc.id}`), synchronize `editLlc`, and update `llcs` table state so added rates are saved instantly and preserved on page refresh without needing to scroll down and click "Save Changes".
  2. *0% Discount Support:* Fixed `setLlcClientDiscounts` in `src/lib/db.ts` which previously dropped `rate = 0` via `rate > 0`. It now supports `rate >= 0 && rate <= 100`, allowing 0% client discounts (e.g., ZVN at 0%) to be saved.
  3. *Immediate Remove & Inline Edit Persistence:* Refactored removal (`✕`) and inline rate editing (`onBlur`/Enter) to immediately persist to `llc_client_discounts`.
  4. *API Return Value & Join Resilience:* Updated `PUT /api/llcs/[id]` to return the freshly saved `client_discounts` array, and converted inner joins on `clients` to `LEFT JOIN` with `COALESCE` in `GET /api/llcs` for data safety.
  5. *Work Order Discount Calculation:* Updated `work-orders/[id]/route.ts` to cleanly accept explicit 0% client-specific discounts without falling back to the LLC-level default rate.

### [2026-11-06] - Fix Preservation Quo Phone & SMS Activity Sync and Pagination Optimization
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:** `src/lib/quo.ts`, `src/lib/gmail.ts`, `src/app/api/kpi/communications/sync/route.ts`, `src/app/(dashboard)/communications/page.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Resolved issue where Quo Phone & SMS activity was not syncing (showing 0 calls/messages or timing out) for Preservation LLCs while Gmail was syncing:
  1. *Automatic Remote Number Discovery:* Fixed number discovery in `syncQuoMetrics` by running `importRemoteQuoPhoneNumbers()` for all active Quo accounts in the department scope (previously only executed if a single `targetLlcId` was passed). Automatically discovered and imported 25 active phone numbers (expanding Preservation phone lines from 21 to 46 active lines across all 10 Preservation LLCs).
  2. *85% Pagination Speedup with Early-Break:* Quo API `/conversations` returns conversations sorted in descending order of `lastActivityAt`. Added an early break in `src/lib/quo.ts` when `lastItemDate < minDate`, avoiding 20 full pagination requests per LLC. Reduced conversation page scans from 200 requests to ~29 requests, eliminating 60+ second timeouts.
  3. *Multi-Date Window & Single-Pass Sync:* Updated `syncQuoMetrics` and `syncGmailMetrics` to accept an array of target dates. Calls and messages retrieved from Quo API are bucketed by date without making redundant network requests.
  4. *UI Sync Button Date Context:* Updated `handleSyncNow` in `src/app/(dashboard)/communications/page.tsx` and `POST /api/kpi/communications/sync` to pass the currently selected period/date. When syncing today, the sync endpoint automatically syncs both today and yesterday, ensuring late calls and ongoing communications are captured.
  5. *Accurate Missed Call Classification:* Updated call status filtering to consider `missed`, `abandoned`, `no-answer`, and `answered === false` as missed calls.

### [2026-11-07] - Teams Chat Watcher Live Edit Refresh & Team Optional Client Routing
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:** `src/lib/teamsWatcherService.ts`, `src/lib/db.ts`, `src/app/api/cro-teams/route.ts`, `src/app/api/cro-teams/[id]/route.ts`, `src/app/api/work-orders/route.ts`, `src/app/api/work-orders/[id]/route.ts`, `src/app/api/dashboard/route.ts`, `src/app/(dashboard)/admin/teams/page.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Resolved Teams Chat Watcher stale message issue and implemented optional client routing for CRO teams:
  1. *Teams Chat Watcher Live Edit Recovery (M15609993):* Fixed issue where `teamsWatcherService` cached rejected messages from the local database first and ignored subsequent live message edits in Microsoft Teams. Updated watcher to compare live Graph API messages against local records and refresh text, client, and LLC metadata. Successfully recovered and created work order `M15609993` under Client MCS and LLC Expert.
  2. *Extended Watcher Scan Window:* Expanded Teams Chat Watcher scan window from 24 to 48 hours in both local database queries and Graph API scans to ensure messages sent over the weekend or previous evening are not dropped from recovery.
  3. *Optional Client Routing for CRO Teams (`cro_team_clients`):* Added `cro_team_clients` table allowing HOD and Managers to assign optional client(s) to a team. Members of that team automatically see work orders belonging to the assigned clients alongside their assigned LLC work orders, across `/work-orders`, `/dashboard`, and work order detail authorization checks.
  4. *Admin Teams UI Enhancement:* Added Optional Clients multi-select with informational banner in Team Create/Edit modal and client badges on Team cards. Updated `wo_count` calculation to aggregate both assigned LLC and optional client work orders.

### [2026-11-07] - Re-import 4285147-1 from Edited Teams Message & Auto-Link Child Work Orders
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:** `src/lib/azureTeams.ts`, `src/lib/teamsSyncService.ts`, `src/lib/teamsWatcherService.ts`, `src/lib/db.ts`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Properly re-imported work order `4285147-1` from edited Teams message `1793980532705` and established robust child work order detection and live message edit synchronization:
  1. *Parent Work Order Auto-Linking:* Enhanced `ingestTeamsMessage` in `src/lib/azureTeams.ts` to detect child work order suffixes (e.g., `-1`, `-2`, `-C1`). Looked up base master project `4285147` (ID: 1103) and automatically linked `4285147-1` (ID: 1155) via `parent_wo_id: 1103` and set `child_scope: "Final Secure"`. Logged cross-reference history on both child and master work order.
  2. *PPW Parser Bug Fix:* Fixed regex in `parseTeamsMessage` which previously matched `PPW Created date: YYYY-MM-DD` and erroneously assigned `ppw = "Created"`. Cleared bogus `'Created'` value to `null`.
  3. *Live Teams Message Edit Tracking (`last_modified`):* Added `last_modified` column to `processed_teams_messages` table and updated background daemon in `src/lib/teamsSyncService.ts` to compare `lastModifiedDateTime` with previously processed timestamps. Edited messages in Microsoft Teams now trigger automatic re-evaluation and ingestion instead of being skipped.
  4. *Automatic Resolution of Prior Rejections:* Updated `azureTeams.ts` and `teamsWatcherService.ts` so that when a work order is successfully created or updated, previous rejected entries in `teams_messages` matching either the child work order number (`4285147-1`) or base number (`4285147`) are marked `action_taken = 'recovered'`, clearing phantom rejection warnings.
  5. *Verified 4285147-1 Record State:* Confirmed WO #1155 is properly populated with Client `ZnZ - MCS` (ID: 27), LLC `Credence` (ID: 11), Address `459 Franklin Rd, Franklin, TN 37069`, Work Type `Final Secure`, Due Date `2026-11-07`, PPW Date `2026-11-06`, assigned CRO `Emily Clark` (ID: 23), assigned team `Credence` (ID: 4), linked to Master Project #4285147 (ID: 1103). Watcher missed queue and pending warnings are clean (0 pending).

### [2026-11-09] - Work Order Comments PPW Job Note Automation & Multi-LLC Integration
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:** `src/lib/db.ts`, `src/lib/ppwAutomationService.ts`, `src/app/api/work-orders/[id]/comments/route.ts`, `src/app/api/work-orders/[id]/comments/retry-ppw/route.ts`, `src/app/api/work-orders/[id]/route.ts`, `src/app/api/llcs/route.ts`, `src/app/api/llcs/[id]/route.ts`, `src/app/api/admin/ppw-automation/route.ts`, `src/app/(dashboard)/admin/llcs/page.tsx`, `src/app/(dashboard)/work-orders/[id]/page.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Built complete outbound integration feeding work order comments into an external automation server to update Job notes in Property Preservation Wizard (PPW):
  1. *Database Schema & Runtime Migration:* Added `ppw_automation_enabled` (INTEGER DEFAULT 0) and `ppw_webhook_url` (TEXT) to `llcs`. Added `ppw_sync_status`, `ppw_sync_at`, `ppw_sync_response` to `wo_comments`. Created `ppw_automation_logs` table with indices on `wo_id` and `created_at`. Seeded `ppw_automation_webhook_url` and `ppw_automation_api_key` in `system_settings`.
  2. *PPW Automation Service (`src/lib/ppwAutomationService.ts`):* Implemented non-blocking asynchronous dispatch (`pushCommentToPpwAutomation`) with 8-second timeout (`AbortController`), authentication header forwarding, LLC-specific URL overrides with global fallback, status recording on `wo_comments`, automatic setting of `ppw_job_note_status = 'Updated'`, and comprehensive audit logging to `ppw_automation_logs`. Included ping connectivity test and comment retry functionality.
  3. *Comment Ingestion Flow & CRO Optimization:* Updated `POST /api/work-orders/[id]/comments` to trigger outbound PPW dispatch. When PPW automation is enabled for the work order's LLC, CROs are spared the manual verification modal, and the comment defaults to `ppw_job_note_status = 'Updated'`.
  4. *Retry Endpoint:* Added `POST /api/work-orders/[id]/comments/retry-ppw` allowing users or administrators to immediately retry failed comment dispatches.
  5. *LLC Admin Management UI (`/admin/llcs`):*
     - Added global `⚡ PPW Automation` modal to configure fallback webhook URL, API key, test endpoint connectivity, inspect recent outbound logs, and toggle automation across all LLC entities.
     - Added interactive `⚡ PPW Auto: Active` / `⚡ PPW Auto: Off` quick-action status badges to LLC table rows.
     - Embedded PPW automation toggle and custom webhook URL override into both Create and Modify LLC modals.
  6. *Work Order Detail UI (`/work-orders/[id]`):* Added informational status banner indicating whether PPW automation is active or off for the order's LLC entity. Added `⚡ PPW Synced`, `⚠️ PPW Sync Failed [Retry]` badges on comment items with inline one-click retry.

### [2026-11-10] - Provision IT & Systems Department & Dedicated Admin Staging
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:** `src/lib/db.ts`, `src/contexts/DepartmentContext.tsx`, `src/app/login/page.tsx`, `src/app/api/auth/login/route.ts`, `src/app/(dashboard)/layout.tsx`, `src/components/ItSystemsDashboard.tsx`, `src/app/(dashboard)/dashboard/page.tsx`, `src/app/api/users/route.ts`, `src/app/api/users/[id]/route.ts`, `src/app/(dashboard)/admin/users/page.tsx`, `src/app/(dashboard)/admin/departments/page.tsx`, `src/app/(dashboard)/admin/communications/page.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Added fourth core operational department for "IT & Systems" (`IT_SYSTEMS`):
  1. *Database & In-Code Migration:* Added `'IT_SYSTEMS'` entry in `departments` table (`name = 'IT & Systems'`, `short_name = 'IT & Systems'`, `icon = '💻'`, `color = '#06b6d4'`, `hod_name = 'Anik Siddiki'`, `hod_email = 'anik@winbridgebd.com'`). Configured runtime migration inside `initializeDb()` in `src/lib/db.ts`.
  2. *Department Context & Switcher:* Extended `DepartmentCode` to include `'IT_SYSTEMS'`, added default department metadata with `isItSystems` helper, and enabled Super Admin switching in `DepartmentContext.tsx` and `DepartmentSwitcher.tsx`.
  3. *Portal Login & Quick Access:* Added dedicated `💻 IT & Systems` portal tab, branding header, email placeholder (`anik@winbridgebd.com`), and 1-click quick login card for Administrator Anik Siddiki in `src/app/login/page.tsx`. Added `IT_SYSTEMS` name resolution in `src/app/api/auth/login/route.ts`.
  4. *Department Sidebar Navigation:* Added dedicated IT & Systems sidebar navigation in `src/app/(dashboard)/layout.tsx` featuring IT Operations Hub, Departments, Users & Staff, LLCs & Integrations, Comm Settings, API URLs & Docs, and Teams Simulator.
  5. *Dedicated IT & Systems Dashboard (`ItSystemsDashboard.tsx`):* Created clean staging operations dashboard with administrator credentials badge, system health telemetry (PPW automation, Teams watcher, Quo VOIP, Gmail IMAP, SQLite WAL database, REST APIs), and quick administrative shortcuts.
  6. *User Management & RBAC Protection:* Updated user creation/update endpoints and Admin Users UI (`/admin/users`) with `IT_SYSTEMS` filtering, department badges, and assignment dropdowns, while maintaining Preservation-only restriction for BDO/BDO Manager roles.

### [2026-11-10] - Universal Multi-Department Planning Menu, Kanban Views & RBAC Deletion Restrictions
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:** `src/lib/db.ts`, `src/app/api/planning/tasks/route.ts`, `src/app/api/planning/tasks/[id]/route.ts`, `src/app/api/planning/tasks/[id]/comments/route.ts`, `src/app/api/planning/tasks/reorder/route.ts`, `src/components/PlanningBoard.tsx`, `src/app/(dashboard)/planning/page.tsx`, `src/app/(dashboard)/layout.tsx`, `src/components/ItSystemsDashboard.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Made Planning and Kanban task management universally available across all four departments with department isolation, multiple view layouts, and strict delete permissions:
  1. *Database Schema & Runtime Migration:* Added `department` column (`TEXT NOT NULL DEFAULT 'IT_SYSTEMS'`) and index `idx_it_tasks_dept` on `it_tasks`. Seeded realistic operational planning tasks across `PRESERVATION`, `RESIDENTIAL_DEVELOPMENT`, and `COMMERCIAL`. Added `getDepartmentStaff(department)` query to resolve assignable users in each department.
  2. *New Navigation Menu (`/planning`):* Added `📌 Planning` menu item to the sidebar navigation across all department layouts (`layout.tsx`): Preservation (after Work Orders), Residential Development (after Projects & Jobs), Commercial (after Commercial Projects), and IT & Systems (after IT Operations Hub).
  3. *Multiple Board View Layouts (`PlanningBoard.tsx`):*
     - `📋 Board View`: Trello-style 4-column drag-and-drop Kanban (`To Do`, `In Progress`, `In Review`, `Done`) with column counters, inline quick-card creation (`+ Add a card`), and drop target highlights.
     - `📑 List / Table View`: Interactive tabular view featuring sortable rows, status pills, priority badges, assignee avatars, due dates, tags, and comment counts.
     - `⚡ Priority Matrix View`: 4-column matrix grouped by Priority (`Urgent`, `High`, `Medium`, `Low`).
     - `👥 By Assignee View`: Workload view grouped by staff member with unassigned cards bucket.
  4. *Strict RBAC Task Deletion Enforcement:*
     - Non-IT Departments (`PRESERVATION`, `RESIDENTIAL_DEVELOPMENT`, `COMMERCIAL`): Tasks can be **Deleted ONLY by HOD and Manager** (`SUPER_ADMIN`, `HOD`, `MANAGER`, `BDO_MANAGER`). Field staff (BDO, CRO, Accounts) are forbidden from deleting tasks via both API enforcement (`DELETE /api/planning/tasks/[id]` returning 403 Forbidden) and UI restrictions (delete button hidden and replaced with `🔒 Deletion restricted to HOD & Managers` badge).
     - IT & Systems (`IT_SYSTEMS`): Any IT Officer, HOD, or Super Admin can delete tasks.
  5. *Task Detail Modal & Discussion Thread:* Integrated rich task inspection modal with live field updates, status switcher, assignee dropdown, due date picker, tags, and persistent task discussion comments thread.

### [2026-11-13] - Preservation Work Order Cancellation Requests Queue & Approval Panel for HOD / Manager
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:** `src/app/api/dashboard/route.ts`, `src/app/api/work-orders/cancellations/route.ts`, `src/app/api/work-orders/route.ts`, `src/app/(dashboard)/dashboard/page.tsx`, `src/app/(dashboard)/work-orders/page.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Built complete, end-to-end work order cancellation request review and approval suite for HODs and Managers in the Preservation Department:
  1. *Dashboard API & Stats Aggregation (`src/app/api/dashboard/route.ts`):* Added `cancellationQueue` querying `wo_cancellation_requests` joining `work_orders`, `users u_req`, `clients`, `llcs`, and `users bdo` for pending requests (`wcr.status = 'PENDING'`). Included pending cancellation counts (`stats.pendingCancellations`) and scoped results to department and role boundaries.
  2. *Dedicated Cancellations API Endpoint (`src/app/api/work-orders/cancellations/route.ts`):*
     - `GET`: Returns pending (or all/approved/rejected) cancellation requests filtered by department and user role.
     - `POST`: Enforces strict RBAC (`isAdmin(user.role)`: `SUPER_ADMIN`, `HOD`, `MANAGER`, `BDO_MANAGER`). Supports `approve` and `reject` actions with review notes.
       - *Approve Action:* Transitions `work_orders.status = 'Cancelled'` and `cancellation_status = 'APPROVED'`, updates request status to `APPROVED`, timestamps review, and logs structured audit entries to `wo_history` and `wo_comments`.
       - *Reject Action:* Clears `work_orders.cancellation_status = NULL` (retaining the order's existing active lifecycle status), sets request status to `REJECTED`, requires rejection reasoning, and records notes to history and comments.
  3. *Master Work Orders Filtering & UI Badges (`src/app/api/work-orders/route.ts` & `src/app/(dashboard)/work-orders/page.tsx`):*
     - Added support for `filter=cancellation_requests` and `status=Cancellation Requested`.
     - Added `⚠️ Cancel Req` badge next to the status badge on the main work orders table rows with tooltip showing the requester's cancellation reasoning.
  4. *High-Visibility HOD & Manager Dashboard UI (`src/app/(dashboard)/dashboard/page.tsx`):*
     - *Action Required Alert Banner:* Displayed prominently at the top of the dashboard whenever pending cancellation requests exist, featuring request count and a 1-click smooth jump button to `#cancellation-queue`.
     - *Stat Cards Integration:* Added `Cancellation Requests` red stat card to both top alert cards and main stat cards with direct click jump.
     - *Work Order Cancellation Requests Queue Card:* Positioned at the very top of the HOD & Manager queue section (`#cancellation-queue`) with sortable table headers, WO number link, client/LLC tags, property address, current status, requesting CRO name/role, quote box with the full cancellation reasoning, US Time (UTC - 5) timestamp, and 1-click action buttons (`✅ Approve`, `↩️ Reject`, `👁️ View`).
     - *Interactive Approval & Rejection Review Modal:* Provides complete work order context, optional approval notes, required rejection reasoning, action impact warnings, and real-time dashboard refresh.
     - *CRO Dashboard Tab:* Added `🚫 Cancellation Requests` tab in the CRO action queues tab bar so CROs can track their submitted requests awaiting management approval.
     - *Reason Line Clamping & Inspection Modal:* Constrained table cells with `-webkit-line-clamp: 2`, `white-space: normal`, and `word-break: break-word` to prevent column spillage across timestamps and actions. Added inline `Show full ▾ / Show less ▴` toggle and dedicated `View Reason Modal` popup with 1-click approve/reject actions.

### [2026-11-17] - Executive AI Analytics Hub Powered by Local Ollama (qwen2.5-coder:7b)
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:** `src/lib/db.ts`, `src/lib/aiAnalyticsService.ts`, `src/app/api/analytics/health/route.ts`, `src/app/api/analytics/chat/route.ts`, `src/app/api/analytics/threads/route.ts`, `src/app/api/analytics/threads/[id]/route.ts`, `src/app/api/analytics/drilldown/route.ts`, `src/app/(dashboard)/analytics/page.tsx`, `src/app/(dashboard)/layout.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Built native, 100% private, and local interactive Executive AI Analytics Hub for Head of Department (HOD), Managers, and Super Administrators powered by local Ollama model `qwen2.5-coder:7b`:
  1. *Database Schema & Runtime Migration:* Added `ai_analytics_threads` (tracks conversation threads, department context, and pinned dashboard states) and `ai_analytics_messages` (persists prompt queries, generated SQL, widget configurations, execution times, and raw data snapshots). Added default Ollama settings in `system_settings` (`ollama_base_url = 'http://localhost:11434'`, `ollama_model = 'qwen2.5-coder:7b'`).
  2. *Local AI Analytics Service (`src/lib/aiAnalyticsService.ts`):*
     - Connects directly to local Ollama (`http://localhost:11434`) without any external cloud APIs, cloud keys, or third-party telemetry.
     - Feeds structured SQLite schema prompt and domain business rules into `qwen2.5-coder:7b`.
     - Validates that all generated SQL is strictly read-only (`SELECT` / `WITH`), blocking destructive statements (`INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `TRUNCATE`, `CREATE`, `PRAGMA`).
     - Includes automatic error-repair retry loop that feeds SQLite execution errors back to the model for self-healing queries.
     - Automatically synthesizes and binds query results into interactive widgets (`kpi`, `bar`, `line`, `donut`, `table`).
  3. *REST API Suite (`src/app/api/analytics/`):*
     - `GET /api/analytics/health`: Telemetry endpoint checking local Ollama connectivity and model availability.
     - `POST /api/analytics/chat`: Handles conversational queries, context history, SQL generation, execution, and persistence.
     - `GET / POST / DELETE /api/analytics/threads`: Manages thread creation, pinned dashboard toggling, title renaming, and deletion.
     - `POST /api/analytics/drilldown`: Deep-query endpoint fetching actual work orders behind any selected chart category or metric.
     - Enforces strict RBAC across all routes (`isAdmin(user.role)`: `SUPER_ADMIN`, `HOD`, `MANAGER`, `BDO_MANAGER`).
  4. *Interactive Executive Frontend (`/analytics`):*
     - *Sidebar & Navigation:* Added `🤖 AI Analytics` to navigation in all departments for `isAdmin(user.role)`.
     - *Dashboard Library:* Pinned Dashboards drawer, Recent Conversations list, and Quick Executive Starter Prompts.
     - *Interactive SVG Visualizations:*
       - **Interactive Bar Chart:** Responsive SVG with hover tooltips and click-to-drill.
       - **Interactive Line Chart:** Trend curve with gradient fill, hover points, and dates.
       - **Interactive Donut Chart:** Multi-color proportional slices, center total metric, and interactive legend.
       - **KPI Metric Cards:** Formatted currency/numbers with trend subtexts.
       - **Interactive Data Table:** Formatted columns, status badges, and 1-click links to work orders.
     - *Click-to-Drill Work Order Drawer:* Clicking on any chart bar, donut slice, or metric opens a right-hand slide drawer displaying matching work orders with links to `/work-orders/[id]`.
     - *Transparency & Auditability:* Collapsible `👁️ View Executed SQL` drawer displaying the exact query and execution latency (`⚡ 18ms`).
     - *Data Export:* Instant 1-click CSV export of raw and drilldown datasets.
     - *Zero Workflow Impact:* Completely isolated from background Teams sync daemons, PPW note dispatchers, and core work order status workflows.








### [2026-11-17] - Work Order State Extraction, Client & State Filters, and Top Header BDO Badge
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:** `src/lib/stateParser.ts`, `src/lib/db.ts`, `src/lib/azureTeams.ts`, `src/app/api/work-orders/route.ts`, `src/app/api/work-orders/[id]/route.ts`, `src/app/api/work-orders/[id]/children/route.ts`, `src/app/(dashboard)/work-orders/page.tsx`, `src/app/(dashboard)/work-orders/[id]/page.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Added US postal state extraction, dedicated database column, filtering, and enhanced top-level BDO assignment visibility:
  1. *US State Parsing Utility (`src/lib/stateParser.ts`):* Implemented regex pattern matching to extract 2-letter US state postal codes from addresses (preceding 5-digit ZIPs, comma-delimited state codes, and trailing states), ignoring placeholder messages such as "Address pending verification".
  2. *Database Schema & Automatic Backfill (`src/lib/db.ts`):*
     - Added column `state TEXT DEFAULT NULL` and index `idx_wo_state` to `work_orders`.
     - Executed safe transactional backfill across all existing records, populating state codes for 1066+ existing work orders.
     - Added `state?: string | null` to `WorkOrder` TypeScript type definitions.
  3. *Ingestion & Mutation Pipelines:*
     - *MS Teams Ingestion (`src/lib/azureTeams.ts`):* Automatically sets `state` during both new work order inserts and existing work order updates.
     - *Manual WO Creation (`src/app/api/work-orders/route.ts`):* Extracts and persists `state` upon creation.
     - *WO Details & Address Edits (`src/app/api/work-orders/[id]/route.ts`):* Automatically re-computes `state` when addresses are modified via `update_address` or `update_details`.
     - *Child WO Ingestion (`src/app/api/work-orders/[id]/children/route.ts`):* Automatically propagates parent state to child work orders.
  4. *State & Client Filters (`src/app/api/work-orders/route.ts` & `src/app/(dashboard)/work-orders/page.tsx`):*
     - `GET /api/work-orders`: Added query filtering for `client` / `client_id` and `state`.
     - *Work Orders Page Filter Bar:* Added **Client** (`All Clients` + client list) and **State** (`All States` + 50 US States) dropdowns alongside Entity (LLC) and Priority.
     - Added 1-click active filter dismiss chips (`✕`) for active Client and State filters.
     - Displayed compact blue state tag (`📍 {wo.state}`) alongside property address in the work orders table.
  5. *Assigned BDO Badge in WO Details Top Header (`src/app/(dashboard)/work-orders/[id]/page.tsx`):*
     - Added a prominent `👤 BDO: {wo.bdo_name}` badge (using `BdoBadge` with personalized color theme) in the primary header badge strip alongside WO#, status, work type, and approval amount. Shows `👤 BDO: Unassigned` if no BDO is assigned.
     - Added `📍 {wo.state}` badge next to the property address in the header.

### [2026-11-18] - BDO Badge High-Contrast Light Mode Fix & Header Pill Unification
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:** `src/lib/bdoColor.ts`, `src/components/BdoBadge.tsx`, `src/app/globals.css`, `src/app/(dashboard)/work-orders/[id]/page.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Fixed low-contrast washed-out text on BDO badges in light mode and eliminated redundant nested boxes in the WO Details header:
  1. *Dual-Theme Color Palette (`src/lib/bdoColor.ts`):*
     - Enhanced all 24 curated BDO palette colors with high-contrast dual-mode tokens (`lightText`, `lightBg`, `lightBorder`, `lightDot`).
     - Yellow/amber/bright hues (e.g. Amber Gold, Warm Yellow, Sun Gold, Lime Green, Mint) that were previously pale and unreadable on white backgrounds now render in deep, crisp, WCAG AAA compliant jewel tones (e.g., `#92400e` text on `#fef3c7` bg with `#fcd34d` border for Amber Gold).
  2. *CSS Custom Property Injection (`src/components/BdoBadge.tsx`):*
     - Replaced hardcoded inline styles (`backgroundColor`, `color`) with CSS custom properties (`--bdo-text-dark`, `--bdo-bg-dark`, `--bdo-text-light`, `--bdo-bg-light`, etc.).
     - Added optional `prefix` prop to allow single-badge rendering with custom icons/labels.
  3. *Global Light Mode Rules (`src/app/globals.css`):*
     - Added `[data-theme="light"] .bdo-badge` and `.theme-light .bdo-badge` rules enforcing `var(--bdo-bg-light)` and `var(--bdo-text-light)`.
     - Added `.wo-header-bdo-badge` modifier to perfectly align with other top header badges.
  4. *Header Pill Layout Unification (`src/app/(dashboard)/work-orders/[id]/page.tsx`):*
     - Removed the outer blue wrapper `<div>` that created an awkward "pill inside a pill" appearance.
     - The BDO badge now renders directly as a single sleek badge `👤 BDO: ● <Name>` with consistent padding and typography matching the surrounding status and work type badges.

### [2026-11-20] - PPW Job Note Automation Webhook API Key Integration & Expert LLC Setup
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:** `src/lib/db.ts`, `src/lib/ppwAutomationService.ts`, `src/app/api/llcs/route.ts`, `src/app/api/llcs/[id]/route.ts`, `src/app/api/admin/ppw-automation/route.ts`, `src/app/(dashboard)/admin/llcs/page.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Resolved 401 Unauthorized errors and integrated API key authentication for external PPW Job Note automation service:
  1. *Diagnosis:*
     - The remote automation service (`http://192.168.0.22:5000/api/webhook/job-note`) requires `x-api-key` / `Authorization: Bearer <API_KEY>` authentication header (`wb_aa8dcbc2f6de392b993c518115f387f3`).
     - Previously, the system lacked per-LLC API key storage, and test pings sent unauthenticated requests resulting in HTTP 401.
  2. *Database Schema & Configuration:*
     - Added `ppw_api_key TEXT` column to `llcs` table with safe in-code migration.
     - Configured API key `wb_aa8dcbc2f6de392b993c518115f387f3` and webhook URL `http://192.168.0.22:5000/api/webhook/job-note` on `Expert` LLC and globally in `system_settings`.
     - Enabled PPW automation for `Expert` LLC (`ppw_automation_enabled = 1`).
  3. *Backend Dispatcher & Testing:*
     - Updated `pushCommentToPpwAutomation` to select `l.ppw_api_key` and resolve hierarchical authentication (`customApiKey || globalApiKey`).
     - Updated `testPpwAutomationEndpoint` with an optional `apiKeyOverride`, increased timeouts to 25s for Playwright browser searching, and verified authentication succeeds.
  4. *Administrative UI (`/admin/llcs`):*
     - Added dedicated "Custom Automation API Key" password inputs in both the Add LLC and Edit LLC modals.
     - Updated "Test Connection" button to dynamically validate the entered or saved API key before saving.

### [2026-11-20] - PPW Job Note Asynchronous Queue Architecture & Immediate WO Comment Posting
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:** `src/lib/ppwAutomationService.ts`, `src/app/api/work-orders/[id]/comments/route.ts`, `src/app/api/work-orders/[id]/comments/retry-ppw/route.ts`, `src/app/api/admin/ppw-automation/route.ts`, `src/app/api/cron/ppw-queue/route.ts`, `src/lib/db.ts`, `src/instrumentation.ts`, `src/app/globals.css`, `src/app/(dashboard)/work-orders/[id]/page.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Decoupled work order comment posting from external PPW automation by introducing an asynchronous 30-second queue worker:
  1. *Immediate Comment Posting:*
     - Work order comments are now inserted immediately into SQLite with `ppw_sync_status = 'queued'` and returned in <20ms (`POST /api/work-orders/[id]/comments`).
     - Users no longer experience UI freezing or 10-25s submission delays.
  2. *30-Second Background Queue Daemon (`startPpwQueueService`):*
     - Created background worker service running every 30 seconds (registered in both `src/instrumentation.ts` and `src/lib/db.ts`).
     - Pulls queued comments (`WHERE ppw_sync_status IN ('queued', 'pending')`) and dispatches them sequentially to avoid overloading the remote Playwright instance.
     - Provided `triggerPpwQueueProcessing()` for immediate asynchronous drain ~300ms after comment creation when worker is idle.
     - Added `GET|POST /api/cron/ppw-queue` and administrative queue management endpoints.
     - Increased timeout for background pushes to 60s to prevent false-positive timeout errors during heavy browser automation.
  3. *Frontend Sync Badges & Instant Retry (`work-orders/[id]/page.tsx` & `globals.css`):*
     - Added dual-mode high-contrast status tags: `⏳ PPW Queued`, `🔄 PPW Syncing...`, `⚡ PPW Synced`, and `⚠️ PPW Push Failed`.
     - Clicking `[Retry]` immediately queues the comment without waiting on network, accompanied by an instant confirmation toast.
  4. *Database Indexes & Data Cleanup:*
     - Added indexes `idx_wo_comments_wo_id` and `idx_wo_comments_sync` (`ppw_sync_status`).
     - Backfilled previously timed-out comment #3910 to `'synced'` after verifying successful placement in PPW.

### [2026-11-20] - PPW Job Note Author Name Attribution & Formatting
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:** `src/lib/ppwAutomationService.ts`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Added author name attribution to external PPW Job Note automation pushes:
  1. *Note Body Formatting:* Automatically formats the outgoing note as `[Author Name]: <comment>` (e.g. `[Simon Boliver]: Locks changed on front door`) so anyone viewing the order in PPW immediately sees who posted the comment in WinOps, avoiding duplicate prefixes if already present.
  2. *Top-Level Author Metadata:* Attached `author_name`, `posted_by`, `user_name`, and nested `author: { id, name, email, role }` to the webhook payload JSON so external automation scripts receive author metadata in both direct and structured formats.
  3. *Test Ping Attribution:* Updated test pings to include `'WinOps System'` as the author.

### [2026-11-21] - Comprehensive Work Order Details Editing Permission for HOD and Managers
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:** `src/app/api/work-orders/[id]/route.ts`, `src/lib/db.ts`, `src/app/(dashboard)/work-orders/[id]/page.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Granted HOD, Manager, Super Admin, and BDO Manager full authority to edit every detail of any Work Order across all departments (`PRESERVATION`, `RESIDENTIAL_DEVELOPMENT`, `COMMERCIAL`) and lifecycle states (`Pending RFO`, `In Progress`, `Paid & Closed`, `Closed`, `Cancelled`):
  1. *Backend Route Overhaul (`src/app/api/work-orders/[id]/route.ts`):*
     - Removed strict cancellation lockout for management roles (`if (existing.status === 'Cancelled' && body.action !== 'revive' && !isAdmin(user.role))`).
     - Overhauled `case 'update_details':` to accept and safely validate all fields: `wo_number` (with uniqueness check per department), `address`, `state` (with auto-extraction via `extractStateFromAddress`), `client_id`, `llc_id`, `work_type`, `priority`, `status`, `ppw`, `ppw_date`, `rfo_date`, `due_date`, `invoice_amount`, `bid_count`, `bid_amount`, `contractor_payment`, `client_invoice_amount`, `assigned_bdo_id`, and `assigned_cro_id`.
     - Automatically recalculates `expected_margin = invoice_amount - contractor_payment`.
     - Logs comprehensive change records into `wo_history` with full attribute names and values.
     - Added `POST` route handler as an alias to `PUT`.
  2. *Database Types (`src/lib/db.ts`):*
     - Added `expected_margin?: number | null;` to the `WorkOrder` type definition.
  3. *Frontend Global Overrides & Action Integration (`work-orders/[id]/page.tsx`):*
     - Defined `canEditAllDetails` and `isManagementOverride` based on `isHodOrManagerStrict`.
     - Granted HOD/Manager override on `canChangePriority`, `canSetPayDate`, `canEditApprovalAmount`, `canUpdateDueDate`, `canEditBdoFinancials`, `canEditAddress`, and `canComment`, bypassing state restrictions (even on Closed/Cancelled WOs).
     - Added `✏️ Edit Details` action button in the action bar for all statuses (active, closed, pending cancellation, and cancelled).
     - Added `✏️ Edit Details` button in the "Work Order Details" card header.
     - Added inline `✏️ Edit` buttons next to WO Number, LLC, PPW, PPW Created Date, and RFO Date.
  4. *Comprehensive Management Edit Modal (`work-orders/[id]/page.tsx`):*
     - Implemented multi-section modal (Core Identification & Status, Property & Entity Associations, Staff Assignments, Dates & PPW Reference, Financials & Bids).
     - Fully populates from work order data, supports department-aware status selection, and updates SQLite state with immediate UI refresh and toast notifications.

### [2026-11-21] - Fix Flag Issue Modal & Universal PPW Job Note Automation for Preservation Comments
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:** `src/app/api/work-orders/[id]/route.ts`, `src/app/(dashboard)/work-orders/[id]/page.tsx`, `src/lib/ppwAutomationService.ts`, `src/app/api/work-orders/cancellations/route.ts`, `src/app/api/work-orders/route.ts`, `src/app/api/payments/route.ts`, `src/app/api/work-orders/[id]/children/route.ts`, `src/app/api/work-orders/[id]/phone-sells/route.ts`, `src/app/api/work-orders/[id]/schedules/route.ts`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Resolved the "Mark Work Order as Issue" modal submission failure and ensured all comments added to Preservation work orders are queued and pushed to PPW Job Note automation:
  1. *Bug Fix — Issue Flagging Parameter Mismatch (`flag_issue`):*
     - Fixed field name mismatch between frontend modal (`handleFlagGeneralIssue` sending `issue_reason`) and backend handler (`case 'flag_issue':` expecting `reason`).
     - Backend now checks `const { reason, issue_reason } = body; const finalReason = (reason || issue_reason || '').toString();` ensuring compatibility with both payload conventions.
     - Frontend `src/app/(dashboard)/work-orders/[id]/page.tsx` updated to send both `reason` and `issue_reason`.
  2. *Universal PPW Job Note Automation for Preservation Comments:*
     - Implemented universal PPW Job Note queueing so **any comment** added to a Preservation work order whose LLC has PPW automation enabled (`ppw_automation_enabled = 1`) is automatically queued (`ppw_sync_status = 'queued'`) and triggers `triggerPpwQueueProcessing()`.
     - Covers:
       - General issue flagging (`flag_issue`)
       - Client/CRO issue flagging (`mark_issue`)
       - Issue resolution (`resolve_issue`)
       - Client pay date updates (`update_client_pay_date`)
       - ECD approved date updates (`set_ecd_approved_date`)
       - Operational status transitions and mandatory notes (`status` changes)
       - Contractor payment edits (`submit` / `resubmit`)
       - Cancellation requests, approvals, rejections, and reinstatements (`cancellations`)
       - New work order creation comments (`POST /api/work-orders`)
       - Payment request notifications (`POST /api/payments`)
       - Child scope notes (`POST /api/work-orders/[id]/children`)
       - Phone sell activity logs (`phone-sells`)
       - Rescheduling logs (`schedules`)
  3. *Centralized PPW Comment Sync Helper (`src/lib/ppwAutomationService.ts`):*
     - Exported `insertWoCommentWithPpwSync(db, params)` helper that checks the work order department (`PRESERVATION`), verifies `llc.ppw_automation_enabled === 1`, sets `ppw_sync_status = 'queued'`, sets `ppw_job_note_status = 'Updated'`, and automatically triggers the background worker.
     - Updated `processPpwQueue` to use `LEFT JOIN users u ON wc.user_id = u.id` with fallback to `'System'` user attribution, ensuring automated/system comments are processed without being dropped.

### [2026-11-21] - Fix Edit Details Modal Crash (expected_margin Column Migration & Resilient JSON Handling)
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:** `src/lib/db.ts`, `src/app/api/work-orders/[id]/route.ts`, `src/app/(dashboard)/work-orders/[id]/page.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Resolved the `JSON.parse: unexpected end of data at line 1 column 1` error encountered when saving edits (including Property Address) in the "Edit Work Order Details" modal:
  1. *Root Cause Analysis:*
     - The "Edit Work Order Details" modal submits all form fields via `action: 'update_details'`.
     - The backend SQL query included `expected_margin = ?` in its `UPDATE work_orders` statement, but the `expected_margin` column had only been added to TypeScript types, not the SQLite database schema.
     - SQLite threw `SqliteError: no such column: expected_margin`, causing an unhandled 500 error from Next.js with an empty/malformed body, leading to the client-side `JSON.parse` failure.
  2. *Database Migration (`src/lib/db.ts` & `winbdo.db`):*
     - Added safe in-code migration inside `initializeDb(db)` in `src/lib/db.ts`: `ALTER TABLE work_orders ADD COLUMN expected_margin REAL DEFAULT NULL`.
     - Executed the column addition on `winbdo.db` and backfilled 228 rows where `invoice_amount` and `contractor_payment` were present (`expected_margin = ROUND(invoice_amount - contractor_payment, 2)`).
  3. *Backend Route Robustness (`src/app/api/work-orders/[id]/route.ts`):*
     - Wrapped the entire `PUT` handler body in a `try...catch` block so any internal or database error returns a structured `{ error: err.message }` JSON response with status 500 rather than crashing.
  4. *Frontend Resilient JSON Parsing (`work-orders/[id]/page.tsx`):*
     - Updated `handleSaveEditDetails` and `performAction` to safely parse JSON with fallback error messaging, preventing any future `JSON.parse` syntax crashes on non-JSON server responses.

### [2026-11-21] - Preservation Imported Today Submenu & System-Wide Eastern Time (UTC - 05:00) Audit
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:** `src/app/(dashboard)/layout.tsx`, `src/app/(dashboard)/work-orders/imported-today/page.tsx`, `src/app/api/work-orders/imported-today/route.ts`, `src/app/api/work-orders/route.ts`, `src/app/api/dashboard/route.ts`, `src/app/api/reports/route.ts`, `src/lib/timezone.ts`, `src/lib/teamsWatcherService.ts`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Added the "Imported Today" submenu under Work Orders for Preservation and conducted an end-to-end system timing audit ensuring all cutoffs, dates, and times strictly align with (UTC - 05:00) Eastern Time (US & Canada):
  1. *Preservation Sidebar Submenu (`src/app/(dashboard)/layout.tsx`):*
     - Added a dedicated submenu under **Work Orders** for the Preservation department:
       - `📁 All Work Orders` (`/work-orders`)
       - `📥 Imported Today` (`/work-orders/imported-today`)
     - Preserved single-item top-level navigation for Residential Development (`Projects & Jobs`) and Commercial (`Commercial Projects`).
     - Refined `isItemActive` logic so detail views (`/work-orders/[id]`) highlight the parent Work Orders menu while `/work-orders/imported-today` highlights the sub-item.
  2. *Dedicated Backend API (`GET /api/work-orders/imported-today`):*
     - Queries all Preservation work orders imported today based strictly on US Eastern Time (`date(wo.created_at) = date('now', '-5 hours')`).
     - Supports optional `date` query parameter for reviewing historical daily import batches.
     - Role-based visibility enforcement (Super Admin/Management can view all; CRO and BDO filtered to their assigned LLCs/teams/orders).
     - Returns enriched Eastern Time formatted timestamps (`import_datetime_eastern`, `import_date_eastern`, `import_time_eastern`), overall daily metrics (pending RFO, need to assign, in progress, total approval value), and filter option lists.
     - Added `filter=imported_today` support to the primary `GET /api/work-orders` route as well.
  3. *Dedicated Frontend View (`/work-orders/imported-today`):*
     - Built comprehensive dashboard with live system clock badge: `🕒 (UTC - 05:00) Eastern Time (US & Canada)`.
     - Displays 5 key summary KPI cards (Total Imported Today, Pending RFO, Need to Assign, In Progress / Field, Total Approval Value).
     - Provides instant client-side search across WO number, address, work type, client, and LLC.
     - Multi-attribute filter dropdowns (Status, Client, LLC, Priority) and custom date picker.
     - Data table displaying prominent two-line US Eastern import timestamps (e.g. `Nov 20, 2026` / `05:11:21 PM EST`), status badges, priority pills, and one-click navigation to details.
     - Built-in CSV export for external reporting.
  4. *System-Wide Timezone Audit & Fixes (UTC - 05:00):*
     - Enhanced `src/lib/timezone.ts` (`formatUtcMinus5DateTime` & `formatUsEasternParts`) to intelligently detect pre-shifted SQLite datetime strings (`YYYY-MM-DD HH:mm:ss`) and prevent accidental double-offsetting.
     - Fixed SQLite date queries across `dashboard/route.ts`, `work-orders/route.ts`, and `reports/route.ts` where raw `date('now')` (which resolves to UTC) was causing evening operations (7:00 PM - 11:59 PM Eastern) to be evaluated against tomorrow's date. Replaced all occurrences with `date('now', '-5 hours')`.
     - Standardized `teamsWatcherService.ts` from machine `'localtime'` to `date('now', '-5 hours')` ensuring server location does not distort ingestion scanning.

### [2026-11-23] - Preservation BDO Menu Restrictions (Imported Today & Communications)
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:** `src/app/(dashboard)/layout.tsx`, `src/app/(dashboard)/work-orders/imported-today/page.tsx`, `src/app/api/work-orders/imported-today/route.ts`, `src/app/(dashboard)/communications/page.tsx`, `src/app/api/kpi/communications/route.ts`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Enforced strict role-based access restrictions preventing BDO members in Preservation from seeing or accessing "Imported Today" and "Communications":
  1. *Sidebar Navigation Guard (`src/app/(dashboard)/layout.tsx`):*
     - Wrapped the Work Orders `subItems` (`Imported Today`) with `user.role !== 'BDO'`. BDO members see only a single top-level `Work Orders` link without the `Imported Today` submenu.
     - Wrapped the `Communications` menu item (`/communications`) with `user.role !== 'BDO'`. BDO members do not see the Communications link in the navigation bar.
  2. *Frontend Route Guards:*
     - In [`/work-orders/imported-today`](file:///home/aneek/WinBDO/src/app/(dashboard)/work-orders/imported-today/page.tsx), if `user?.role === 'BDO'`, rendering is intercepted with an "Access Restricted" message and redirect link to `/work-orders`, and data fetching is skipped.
     - In [`/communications`](file:///home/aneek/WinBDO/src/app/(dashboard)/communications/page.tsx), if `user?.role === 'BDO'`, rendering is intercepted with an "Access Restricted" message and redirect link to `/dashboard`, and communication KPI fetching is skipped.
  3. *Backend API Security Guards:*
     - `GET /api/work-orders/imported-today` returns `403 Forbidden` if `user.role === 'BDO'`.
     - `GET /api/kpi/communications` returns `403 Forbidden` if `user.role === 'BDO'`.

### [2026-11-24] - Strict LLC-Based Isolation for Preservation CROs (Zero Cross-LLC Leakage)
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:** `src/app/api/work-orders/route.ts`, `src/app/api/dashboard/route.ts`, `src/app/api/work-orders/[id]/route.ts`, `src/app/api/work-orders/imported-today/route.ts`, `src/app/api/work-orders/[id]/comments/route.ts`, `src/app/api/work-orders/cancellations/route.ts`, `src/app/api/llcs/route.ts`, `src/app/api/work-orders/by-address/route.ts`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Resolved issue where Contractor Relations Officers (CROs) in Preservation were able to see all work orders across the entire company due to broad client-matching (`cro_team_clients` matching client 1 / MCS). Strictly isolated CRO work order visibility, statistics, and modification permissions to their assigned LLCs:
  1. *Root Cause Fix (Client Leakage Elimination):*
     - In Preservation, MCS (`client_id = 1`) was mapped to almost every CRO team in `cro_team_clients`. Because queries contained `OR wo.client_id IN (SELECT client_id FROM cro_team_clients WHERE team_id IN (...))`, every CRO matched virtually all ~1,300+ work orders in the database.
     - Removed the broad `cro_team_clients` check for Preservation work order queries and detail guards.
  2. *Strict LLC Scoping across Preservation Endpoints:*
     - In `GET /api/work-orders`, `GET /api/dashboard`, `GET /api/work-orders/imported-today`, and `GET /api/work-orders/cancellations`, Preservation CRO filtering strictly enforces:
       `wo.llc_id IN (SELECT llc_id FROM llc_cro_assignments WHERE cro_id = ? UNION SELECT l.id FROM llcs l JOIN cro_team_members ctm ON l.team_id = ctm.team_id WHERE ctm.cro_id = ?)`
     - Scoped dashboard KPI counts, `pendingRfoQueue`, `followUpQueue`, `submittedQueue`, `rtvQueue`, `rfoMarkedQueue`, `croIssuesQueue`, and `cancellationQueue` to only the CRO's assigned LLCs.
     - Scoped `myLlcs` on dashboard and `GET /api/llcs` to return only the CRO's assigned LLCs for dropdown pickers.
     - Scoped `GET /api/work-orders/imported-today` summary stats (`overallStats`) and LLC filter options to the CRO's assigned LLCs.
  3. *Work Order Detail & Action Security Guards (`GET` & `PUT /api/work-orders/[id]`):*
     - `GET /api/work-orders/[id]` verifies `wo.llc_id` belongs to the CRO's assigned LLCs. Direct URL access to a work order from another LLC returns `403 Forbidden`.
     - `PUT /api/work-orders/[id]` verifies `existing.llc_id` belongs to the CRO's assigned LLCs (`isEligibleCro`), blocking all actions and status edits with `403 Forbidden` if not assigned to that LLC.
  4. *Comments & Property Address Isolation:*
     - `POST /api/work-orders/[id]/comments` rejects comments from CROs on work orders belonging to other LLCs with `403 Forbidden`.
     - `GET /api/work-orders/by-address` filters address history for Preservation CROs to only work orders of their assigned LLCs.

### [2026-11-24] - Dedicated Preservation Mark Work Order as RFO API Based on WO Number
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:** `src/app/api/work-orders/mark-rfo/route.ts`, `src/app/api/preservation/mark-rfo/route.ts`, `src/app/api/admin/api-urls/route.ts`, `src/app/(dashboard)/admin/api-urls/page.tsx`, `src/middleware.ts`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Created dedicated and robust REST endpoints (`POST /api/work-orders/mark-rfo` and alias `POST /api/preservation/mark-rfo`) to mark Preservation work orders as RFO (Ready for Office) based directly on `wo_number`:
  1. *Core Workflow Transitions:*
     - Looks up Preservation work orders by `wo_number` (case-insensitive and whitespace trimmed).
     - Transitions work order `status` to `'Need to Assign'`.
     - Sets `rfo_date` to current US Eastern Time (UTC - 5) date (`YYYY-MM-DD`) or accepts custom `rfo_date`.
     - Sets `updated_at` to current US Eastern Time (`YYYY-MM-DD HH:mm:ss`).
     - Auto-assigns `assigned_cro_id` (preserves existing or sets to the executing CRO).
     - Records full audit trail in `wo_history` with action `'Marked as RFO (Ready for Office)'`.
  2. *PPW Job Note Integration:*
     - If optional `notes` or `comment` is supplied in the request, inserts the comment into `wo_comments` and triggers automatic queue processing for remote PPW push if PPW automation is enabled on the work order's LLC.
  3. *Batch & Flexible Parameter Support:*
     - Accepts single `wo_number` or batch array `wo_numbers: ["WO-1", "WO-2"]` (or comma-separated string).
     - Supports optional `force: true` to override already-RFO checks.
     - Supports `POST` (JSON and Form Data) and `GET` (with `?wo_number=...` for one-click execution or without parameters for self-documenting JSON API schema and curl examples).
  4. *Security & RBAC Enforcement:*
     - Handled via `resolveApiCaller`, supporting active session cookies, Bearer JWT, `X-API-Key`, and third-party callers.
     - Middleware updated to route `/api/work-orders/mark-rfo` and `/api/preservation/mark-rfo` through API auth.
     - Preservation CRO role strictly checked against assigned LLCs via `getCroAssignedLlcIds(user.id)`, returning `403 Forbidden` for cross-LLC attempts.
     - BDO role blocked with `403 Forbidden`.
  5. *Documentation & Admin Console:*
     - Documented in `/admin/api-urls` API specifications console with interactive curl commands and payload references.

### [2026-11-24] - Preservation BDO Member Workload Filter in All Work Orders (Excluding Submitted WOs)
- **Author / Agent:** Gemini 3.8 Flash (High) / Antigravity IDE
- **Files Affected:** `src/app/(dashboard)/work-orders/page.tsx`, `src/app/api/work-orders/route.ts`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Added dedicated BDO member dropdown filter in "All Work Orders" for Preservation to view active workloads per BDO while strictly excluding submitted and completed work orders:
  1. *Frontend Role & Department Gating (`src/app/(dashboard)/work-orders/page.tsx`):*
     - Filter dropdown is strictly visible only to **Manager, HOD, and BDO Manager** (`user.role === 'SUPER_ADMIN' || user.role === 'HOD' || user.role === 'MANAGER' || user.role === 'BDO_MANAGER'`).
     - Restricted to **Preservation Only** (`isPreservationOnly`), automatically hidden when browsing other departments.
     - Displays beside existing LLC and Client dropdowns with active BDO indicator pill and instant one-click clear button (`✕`).
  2. *Active Workload Query & Submitted Orders Exclusion (`GET /api/work-orders`):*
     - Supports `bdo_id`, `bdo`, and `assigned_to` query parameters.
     - When filtering by BDO in Preservation, strictly excludes submitted and closed orders:
       `wo.status NOT IN ('Submitted', 'Re-submitted', 'Re-Submitted', 'Completion, Submitted Only', 'TETP', 'Waiting For Conjunction', 'No Charge in V360', 'Vendor Submitted, Holding Contractor Invoice', 'Paid & Closed', 'Closed')`
     - Allows management to see exactly what active work orders are in each BDO's hands (`Not in Action`, `In Progress`, `Issue`, `In field Submission`) without being overwhelmed by historical submitted orders.

### [2026-11-25] - Version 2.9.33: Status Display, Daily Reporting Overhaul & In-Field Lifecycle Fixes
- **Author / Agent:** Claude Sonnet (Thinking) / Antigravity IDE
- **Files Affected:** `src/app/(dashboard)/work-orders/[id]/page.tsx`, `src/app/api/reports/daily/route.ts`, `src/app/(dashboard)/reports/daily/page.tsx`, `src/app/api/dashboard/route.ts`, `src/app/(dashboard)/dashboard/page.tsx`, `src/app/api/work-orders/[id]/route.ts`, `src/app/api/work-orders/mark-rfo/route.ts`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:**

  1. *Current Status Prominently Displayed in WO Details:*
     - Header: Wrapped status badge in labeled "Status: [badge]" container.
     - Details Card: Dedicated "Current Status" row spanning full width at top of info-grid with colored badge (larger, bolder), In-Field Submitted sub-badge, Issue sub-badge, and Change Status button.

  2. *Daily Reporting — Exclude Pre-RFO (Pending RFO) Work Orders:*
     - CTE gates: wo.status != 'Pending RFO' AND rfo_date IS NOT NULL (or status not in pre-RFO set), combined with persistent OR-arm for 5 holding statuses.
     - statusCountsQuery, approval amount, and imported count queries also filter out Pending RFO.

  3. *Daily Reporting — Persistent Submitted Statuses Always Show:*
     - 'Completion, Submitted Only', 'TETP', 'Waiting For Conjunction', 'No Charge in V360', 'Vendor Submitted, Holding Contractor Invoice' always appear in BDO Manager daily reporting until status changes.
     - New metric total_persistent_submitted returned. KPI card relabeled "Holding Submissions".

  4. *BDO Dashboard — Persistent Submitted Statuses Never Date-Excluded:*
     - BDO baseCondition only date-excludes standard Submitted/Re-Submitted; the 5 persistent statuses have no date gate.
     - submittedQueue uses OR split: standard submitted (today only) OR persistent holding statuses (always).

  5. *In-Field Workflow Lifecycle:*
     - BDO inProgressQueue: includes In field Submission + In field Submitted.
     - CRO pendingRfoQueue: Pending RFO + In field Submitted (CRO marks RFO); In field Submission shows info pill.
     - (Superseded in v2.9.34: Mark RFO on an in-field WO now auto-assigns the in-field BDO instead of clearing it.)

### [2026-11-26] - Version 2.9.34: Preservation In-Field BDO Pre-Assignment & RFO Auto-Assign (Skip Need to Assign)
- **Author / Agent:** Claude Opus / Antigravity IDE
- **Files Affected:** `src/app/api/work-orders/[id]/route.ts`, `src/app/api/work-orders/mark-rfo/route.ts`, `src/app/(dashboard)/work-orders/[id]/page.tsx`, `src/app/(dashboard)/dashboard/page.tsx`, `src/app/(dashboard)/reports/daily/page.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:**
  1. *BDO assignment allowed for `In field Submission` (pre-RFO exception):* The Preservation RFO assignment gate in `PUT /api/work-orders/[id]` (`action: 'assign'`) now allows assigning a BDO when status is `In field Submission`, even without `rfo_date`. All other pre-RFO WOs (`Pending RFO`) are still blocked (400). The Assign modal in WO details no longer shows the lock for in-field WOs and explains the auto-assign behavior.
  2. *RFO auto-assign to in-field BDO:* `mark_rfo` (WO details / dashboard) and `POST /api/work-orders/mark-rfo` (WO-number API): if a Preservation WO is `In field Submitted` / `In field Submission` AND has `assigned_bdo_id`, marking RFO sets `status = 'Not in Action'`, keeps the BDO, sets `rfo_date`, skipping `Need to Assign`. History: "Auto-assigned to in-field BDO … (skipped Need to Assign)". If no BDO is assigned, falls back to `Need to Assign`. This supersedes the v2.9.33 behavior that cleared `assigned_bdo_id`.
  3. *Lifecycle:* `Pending RFO` → (CRO) `In field Submission` → (HOD/Manager/BDO Manager) assign BDO → (BDO) `In field Submitted` → (CRO) Mark RFO → `Not in Action` in that BDO's "Waiting to Start" queue.
  4. *UI:* CRO dashboard RFO confirm text for in-field WOs names the BDO it will be auto-assigned to. Daily Reporting status column badge now wraps long statuses (e.g. "Vendor Submitted, Holding Contractor Invoice") instead of overflowing into the Client/LLC column.

### [2026-11-27] - Version 2.9.35: Automatic 15-Minute Background Communication Sync (Quo & Gmail) & Last Update Indicator
- **Author / Agent:** Gemini / Antigravity IDE
- **Files Affected:** `src/lib/communicationSyncService.ts` (new), `src/instrumentation.ts`, `src/lib/db.ts`, `src/lib/quo.ts`, `src/lib/gmail.ts`, `src/lib/timezone.ts`, `src/app/api/kpi/communications/sync/route.ts`, `src/app/api/kpi/communications/route.ts`, `src/app/api/admin/communications/route.ts`, `src/components/CommunicationKpis.tsx`, `src/app/(dashboard)/communications/page.tsx`, `src/app/(dashboard)/admin/communications/page.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:**
  1. *15-Minute Background Sync Service (`src/lib/communicationSyncService.ts`):*
     - Runs `runCommunicationSyncOnce({ source: 'auto' })` every 15 minutes (`COMM_SYNC_INTERVAL_MS = 15 * 60 * 1000`) via `startCommunicationAutoSyncService()` registered in `src/instrumentation.ts` and `src/lib/db.ts`.
     - Uses smart boot scheduling (at least 20s delay after startup, or remainder of 15-min interval if synced recently) and `.unref()` timers.
     - Enforces single-flight concurrency lock (`global.__commAutoSyncRunning`) so manual and automatic syncs never collide.
     - Persists UTC ISO timestamps and run summaries in `system_settings` (`comm_last_sync_at`, `comm_last_sync_quo_at`, `comm_last_sync_gmail_at`, `comm_last_sync_source`, `comm_last_sync_status`, `comm_last_sync_summary`), normalizing bare SQLite `datetime('now')` UTC fallbacks to `Z`-suffixed ISO strings so US Eastern Time (UTC - 5) formatting is never skipped.
  2. *Non-Blocking Hardening (`db.ts`, `quo.ts`, `gmail.ts`):*
     - Added `PRAGMA busy_timeout = 5000` in `getDb()` to prevent `SQLITE_BUSY` during concurrent background writes.
     - Added `AbortSignal.timeout(15000)` on Quo & Gmail HTTP calls, sequentialized remote phone number imports with `setImmediate` yields between accounts and lines, and added `socket.destroy()` + `close` handling in Gmail IMAP TLS sockets so hung connections never leak or block the event loop.
  3. *API & UI "Last Updated" Visibility (`timezone.ts`, KPI/Admin endpoints & UIs):*
     - Added `GET /api/kpi/communications/sync` for sync status polling, updated `POST /api/kpi/communications/sync` (with `BDO` 403 guard & US UTC-5 timestamps), and attached `syncStatus` to `GET /api/kpi/communications` and `GET /api/admin/communications`.
     - Added `formatRelativeTimeAgo()` in `src/lib/timezone.ts`.
     - Updated `CommunicationKpis.tsx`, `/communications`, and `/admin/communications` to show live auto-sync pill (`🟢 Auto-Sync: Every 15m` / `🔄 Auto-Syncing...`), prominent **Last updated** timestamp in US Eastern Time with relative age and Auto/Manual tag, Quo/Gmail/Next-sync breakdown tooltip, and 60s silent client refresh when tab is visible.

### [2026-11-28] - Version 2.9.36: Universal USA Time (UTC - 5) Audit Logging & Preservation Submitted/Re-Submitted Date-Scoped Visibility
- **Author / Agent:** Gemini / Antigravity IDE
- **Files Affected:** `src/lib/timezone.ts`, `src/lib/db.ts`, `src/app/api/work-orders/[id]/route.ts`, `src/app/api/work-orders/route.ts`, `src/app/api/dashboard/route.ts`, `src/app/api/reports/daily/route.ts`, `src/app/(dashboard)/work-orders/[id]/page.tsx`, `src/app/(dashboard)/work-orders/page.tsx`, `src/app/(dashboard)/dashboard/page.tsx`, `src/app/(dashboard)/reports/daily/page.tsx`, `src/app/(dashboard)/reports/page.tsx`, `src/app/(dashboard)/payments/page.tsx`, `src/app/(dashboard)/teams-simulator/page.tsx`, `src/app/components/AddressHistoryModal.tsx`, `src/app/api/teams/test-send/route.ts`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:**
  1. *Universal USA Time (UTC - 5) Audit Logging & UI Formatting:*
     - Executed one-time idempotent DB migration (`tz_utc_minus_5_logs_migrated_v1`) shifting existing UTC rows in `wo_history`, `wo_comments`, `wo_cancellation_requests`, and `work_orders` (`rtv_at`, `issue_raised_at`, `issue_resolved_at`) to USA Eastern Time (UTC - 5).
     - Changed table defaults and added SQLite `AFTER INSERT` triggers (`trg_wo_history_est_created_at`, `trg_wo_comments_est_created_at`, `trg_wo_cancel_req_est_created_at`) so all newly logged timeline events, comments, and cancellation requests are stored strictly in USA Time (UTC - 5) even when inserted via `DEFAULT`.
     - Added `formatUtcMinus5Date()` and `parseUsEasternToEpochMs()` in `src/lib/timezone.ts` and replaced browser-local `toLocaleString` / `toLocaleTimeString` / `toLocaleDateString` calls across the Activity Timeline (`work-orders/[id]`), Dashboard Recent Activity, Daily Reporting event logs/exports, All Work Orders, Standard Reports, Payments, Address History modal, and Teams Simulator so nothing displays in Bangladeshi/machine local time.
  2. *Preservation `Submitted` & `Re-Submitted` Date-Scoped Visibility:*
     - Backfilled `work_orders.submitted_at` (guarded by `wo_submitted_at_est_backfilled_v1`) in USA Time (UTC - 5) for all Preservation `Submitted`/`Re-Submitted` work orders and updated `submit`, `resubmit`, `change_status`, and `update_details` mutations in `/api/work-orders/[id]` to record `submitted_at` in USA Time (UTC - 5).
     - Updated `GET /api/work-orders` and `GET /api/dashboard`: standard `'Submitted'`, `'Re-submitted'`, `'Re-Submitted'` orders appear for assigned BDOs **only on their submission/re-submission date** (`UTC - 5`), and are otherwise accessible only under All Work Orders for HOD, Manager, BDO Manager, and Accounts.
     - Updated `GET /api/reports/daily`: added `scoped_daily_work_orders` CTE so `'Submitted'`, `'Re-submitted'`, and `'Re-Submitted'` WOs appear in Daily Reporting (both table rows and status counts) **only on the selected `targetDate` matching their submission date**, while navigating back to that historical date displays them cleanly. Persistent holding statuses remain visible until changed.

### [2026-12-02] - Version 2.9.37: Preservation Map & Proximity Geocoding Overhaul & Re-Geocode Tooling
- **Author / Agent:** Claude Sonnet / Antigravity IDE
- **Files Affected:** `src/lib/geocoding.ts`, `src/lib/geoUtils.ts` (new), `src/app/api/preservation/contractors/geocode/route.ts`, `src/app/api/preservation/contractors/route.ts`, `src/app/api/preservation/contractors/[id]/route.ts`, `src/app/api/preservation/contractors/route-distance/route.ts`, `src/components/PreservationCrewsMap.tsx`, `src/app/(dashboard)/preservation/contractors/page.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Resolved wrong crew pin coordinates (e.g., Edify LLC crew in Eight Mile, AL and Credence crew in Ethridge, TN resolving to Dallas, TX) and multiple interactive map & proximity ranking bugs:
  1. *6-Tier Cascading US Geocoder (`src/lib/geocoding.ts` & client-safe `src/lib/geoUtils.ts`):*
     - Replaced the single Nominatim + fake Dallas (`32.7767, -96.7970`) default fallback with a cascading pipeline: **US Census Bureau Geocoder** (rooftop street interpolation) → **OpenStreetMap Nominatim** (full US-scoped query) → **Photon (Komoot)** → **Nominatim City/State/ZIP** fallback → **Zippopotam + Nominatim Postal Code** lookup → **Word-boundary & state-validated offline US major city centroids**.
     - Switched server HTTP lookups to explicit IPv4 `https.get(..., { family: 4 })` (avoiding Node.js Happy Eyeballs 250ms IPv6->IPv4 aborts on `geocoding.geo.census.gov`) and extracted client-safe distance/drive-time helpers (`haversineDistanceMiles`, `estimateDriveTimeMinutes`, `formatDriveTime`) into `src/lib/geoUtils.ts`.
     - Added US 50-state + DC validation (`extractUsState`, `matchesExpectedState`) and Nominatim county-vs-city coincidence guarding (`"Houston, TX"` never resolves to `"Houston County"` 110 miles north; `"Columbus, GA"` never resolves to Columbus, OH).
     - Unresolvable addresses now return `null` instead of falling back to Dallas, TX.
  2. *API Enhancements & Re-Geocoding (`geocode`, `contractors`, `[id]`, `route-distance`):*
     - Added `action: 'regeocode_all'` (LLC-scoped for CROs) and `action: 'regeocode_one'` to `POST /api/preservation/contractors/geocode`, returning precision (`rooftop`, `street`, `city`, `zip`, `approx`) and provider metadata.
     - Updated `POST /api/preservation/contractors` and `PATCH /api/preservation/contractors/[id]` to support optional explicit `latitude`/`longitude` and `force_regeocode`, avoid redundant geocoding on unchanged addresses, clear stale coordinates if a changed address cannot resolve, and return `geocodingWarning` (surfaced via toast).
     - Added optional `skipMatrix` flag to `POST /api/preservation/contractors/route-distance` when loading a single crew highway route.
  3. *Map & Proximity UI Fixes (`src/components/PreservationCrewsMap.tsx`, `contractors/page.tsx`):*
     - Added `mapReady` state eliminating the async Leaflet init race condition where pins could be skipped on initial render.
     - Memoized `crewsWithCoords`, `displayedCrews`, `missingCoordsCount`, and `displayedCrewsSig` so typing in the target search input never wipes pins or closes popups.
     - Fixed parent `selectedLlcId` reset to `'all'`, enabled automatic map bounds re-fitting when switching LLC/status filters (including zoom 12 centering for single-crew LLCs), and wired automatic proximity re-ranking/route updates when filters change while a target location is active.
     - Added OSRM road-#1 vs Haversine-#1 route reconciliation, 0-crew target panning, target precision badge (`Exact Address`, `Street`, `City Area`, `ZIP Area`), and **"🔄 Re-Geocode Pins"** toolbar button.
     - Backfilled existing `preservation_contractors` coordinates in `winbdo.db` (moving Edify LLC `id=6` to Eight Mile, AL and Credence LLC `id=7` to Ethridge, TN).

### [2026-12-02] - Version 2.9.38: Universal Column Sorting Across All Application Data Tables
- **Author / Agent:** Claude Sonnet / Antigravity IDE
- **Files Affected:** `src/lib/tableSort.ts`, `src/app/globals.css`, `src/app/(dashboard)/work-orders/imported-today/page.tsx`, `src/app/(dashboard)/work-orders/[id]/page.tsx`, `src/app/components/AddressHistoryModal.tsx`, `src/app/(dashboard)/dashboard/page.tsx`, `src/components/CommercialDashboard.tsx`, `src/components/ResidentialDevDashboard.tsx`, `src/components/PlanningBoard.tsx`, `src/app/(dashboard)/reports/daily/page.tsx`, `src/app/(dashboard)/reports/pp/page.tsx`, `src/app/(dashboard)/reports/page.tsx`, `src/app/(dashboard)/payments/page.tsx`, `src/app/(dashboard)/preservation/contractors/page.tsx`, `src/app/(dashboard)/rd/permits/page.tsx`, `src/app/(dashboard)/rd/contractors/page.tsx`, `src/app/(dashboard)/communications/page.tsx`, `src/app/(dashboard)/admin/communications/page.tsx`, `src/app/(dashboard)/admin/llcs/page.tsx`, `src/app/(dashboard)/admin/api-urls/page.tsx`, `src/app/(dashboard)/analytics/page.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Added consistent 3-state click/keyboard column sorting (Ascending $\rightarrow$ Descending $\rightarrow$ Reset) via `<SortableTh>` across every single data column in all **55 `<table>` components** (**355 sortable data columns**; only Action/Actions and bulk-select checkbox headers remain non-sortable):
  1. *Shared Sorting Engine & Theme Polish (`src/lib/tableSort.ts`, `src/app/globals.css`):*
     - Extracted and exported pure `sortTableItems` comparator helper and added `useMultiTableSort()` hook for pages/views with multiple or dynamically looped tables.
     - Improved `NaN` empty handling (always sorted to bottom), formatted numeric string parsing (`$1,250.50`, `-450`, `85.4%`), and broadened date key / ISO date prefix parsing.
     - Added `[data-theme="light"]` / `.theme-light` CSS overrides for `.sort-arrow-btn` and `.th-sortable.th-sorted` for crisp contrast in light mode.
  2. *Work Orders, Modals & Dashboards:* Added sorting to Imported Today, WO Details Payment Requests, Property Address History Modal (sorted before pagination), remaining columns in Dashboard queues/cancellations (`Assigned BDO`, `Issue Type`, `Address`, `Current Status`, `Cancellation Reason`, `Review Status`), Commercial Contracts (sorted before `.slice(0, 10)`), RD Revert History + active stage tables, and Planning List View.
  3. *Reports, Financial, Contractors & Admin:* Added sorting to Daily Reporting (WO table before pagination + Audit Events), P&P Reporting (WO table before pagination + Audit Events), all 8 tables in Standard Reports (`statusBreakdown`, `workTypeBreakdown`, `propertyStats`, `bdoStats`, `llcStats`, `clientStats`, and detailed WOs before pagination), Payments (Queue + Email Logs), Preservation Contractors, RD Permits, RD Contractors, Communications (5 tables), Admin Communications (Quo Phone Lines + Gmail Accounts), Admin LLCs (main table remaining columns + LLC WOs modal before pagination + PPW Dispatch Logs), Admin API URLs Payload Specs, and AI Analytics dynamic table widgets (sorted before `.slice(0, 20)`).
  4. *Daily, P&P & Reports `.table-compact` Header & UX Polish (`globals.css`, `reports/daily`, `reports/pp`, `reports`):*
     - Added `min-width: 0; flex: 0 1 auto;` on `.th-sort-label`, increased `.sort-icon-neutral` opacity (`0.85`), and improved `.sort-arrow-btn` contrast in both dark and `[data-theme="light"]`/`.theme-light` themes.
     - Added horizontal scroll floor `minWidth` on `.table-compact` report tables (`1380px`/`1080px` on Daily Reporting, `1460px`/`1080px` on P&P Reporting, `1380px` on Reports Detailed WOs) with balanced column `%` widths so sort controls never crush narrow headers.
     - Reset pagination `page` to `1` on sort changes (`woSort.sortKey` / `woSort.sortDirection`) and switched `invoice_amount` sort extractors to preserve `null` instead of coercing to `0` so missing amounts stay sorted at the bottom.

### [2026-12-02] - Version 2.9.39: System-Wide Multi-Department Notification Center
- **Author / Agent:** Claude Sonnet / Antigravity IDE
- **Files Affected:** `src/lib/timezone.ts`, `src/lib/db.ts`, `src/lib/notifications.ts`, `src/app/api/notifications/route.ts`, `src/app/api/notifications/[id]/route.ts`, `src/contexts/NotificationContext.tsx`, `src/components/NotificationBell.tsx`, `src/app/(dashboard)/layout.tsx`, `src/app/(dashboard)/notifications/page.tsx`, `src/app/globals.css`, `src/app/api/planning/tasks/**`, `src/app/api/it/tasks/**`, `src/app/api/rd/permits/**`, `src/app/api/rd/contractors/**`, `src/app/api/preservation/contractors/**`, `src/app/api/llcs/[id]/documents/route.ts`, `src/app/api/clients/route.ts`, `src/app/api/llcs/route.ts`, `src/app/api/cro-teams/route.ts`, `src/app/api/users/route.ts`, `src/lib/ppwAutomationService.ts`, `src/app/api/rd/stage-reverts/route.ts`, `src/lib/rdFinancialEdits.ts`, `src/app/api/work-orders/cancellations/route.ts`, `src/app/api/work-orders/[id]/route.ts`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Implemented a comprehensive, department-scoped, role-aware notification center covering all 4 WinOps departments (`PRESERVATION`, `RESIDENTIAL_DEVELOPMENT`, `COMMERCIAL`, `IT_SYSTEMS`):
  1. *Hybrid Capture Storage & Trigger (`src/lib/db.ts`, `src/lib/notifications.ts`):*
     - Created `notifications`, `notification_reads` (per-user read/unread/dismiss), and `notification_user_state` (`last_read_all_id` watermark) tables with composite indexes in `initializeDb()`.
     - Added SQLite `AFTER INSERT ON wo_history` trigger `trg_wo_history_to_notifications` automatically capturing every work order event across the entire system (Teams ingestion, Watcher recovery, third-party API, status changes, RFO, BDO/CRO/team/contractor assignments, job notes/PPW comments, RTV & 48h auto-escalations, cancellations, RD stage transitions/reverts, financial edits, payment queue/approvals) using US Time (UTC - 5). Backfilled the latest 25 historical `wo_history` rows on first initialization.
     - Exported `createNotification()`, `getNotificationsForUser()`, `markNotificationRead()`, `markAllNotificationsRead()`, `dismissNotification()`, and `initNewUserNotificationWatermark()` in `src/lib/notifications.ts`.
  2. *Non-WO Module Hooks & Decision Feedback:*
     - Added `createNotification` hooks to Planning Board tasks/comments, IT & Systems Kanban tasks/comments, RD Plans & Permits, RD Contractors, Preservation Contractors & Crews, LLC Compliance Documents, Admin entity creation (Clients, LLCs, CRO Teams, Users), PPW automation sync failures, and requester-targeted decision notifications on stage revert, financial correction, and cancellation approvals/rejections.
  3. *Role & Department RBAC (`src/lib/notifications.ts`, `/api/notifications`):*
     - `HOD`, `MANAGER`, `BDO_MANAGER` receive all notifications for their assigned department; `SUPER_ADMIN` can inspect all departments or scope to any department; `ACCOUNTS` receives payment alerts and direct alerts; `BDO`, `CRO`, and `OFFICER` receive only notifications directly targeted to them within their department.
  4. *UI, Bell Popover, Live Toasts & `/notifications` (`NotificationContext.tsx`, `NotificationBell.tsx`, `notifications/page.tsx`, `globals.css`, `layout.tsx`):*
     - Added `formatUsEasternRelativeTime` in `src/lib/timezone.ts` using `parseUsEasternToEpochMs`.
     - Added Bell trigger + pulsing unread badge to sidebar header and mobile topbar, floating portal popover panel with instant filter chips (`All`, `Unread`, `WOs`, `Status`, `Notes`, `Assign`, `Urgent`), 15s visibility-aware background polling, live bottom-right toast stack with mute toggle, sidebar `Notifications` nav badge across all 4 departments, and dedicated `/notifications` page with KPIs, search/category/severity/department filters, and pagination (Vanilla CSS dark + light modes).

### [2026-12-02] - Version 2.9.40: Google Maps Platform Integration for Preservation Map & Proximity
- **Author / Agent:** Claude Sonnet / Antigravity IDE
- **Files Affected:** `.env.local`, `src/lib/geocoding.ts`, `src/app/api/preservation/contractors/geocode/route.ts`, `src/app/api/preservation/contractors/route-distance/route.ts`, `src/components/PreservationCrewsMap.tsx`, `src/app/globals.css`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Switched Preservation Contractors & Crews Map & Proximity from Leaflet/OpenStreetMap + OSRM to **Google Maps Platform (Essentials Tier)** with separate Browser (`NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`) and Server (`GOOGLE_MAPS_API_KEY`) keys and automatic fallback to free tiers if keys are missing or daily quotas are reached:
  1. *Backend Google Geocoding & Routes (`src/lib/geocoding.ts`, `geocode/route.ts`, `route-distance/route.ts`):*
     - Added Tier 0 Google Geocoding API (US-scoped & state-validated) at the head of `geocodeAddress()`, falling back cleanly to US Census $\rightarrow$ Nominatim $\rightarrow$ Photon $\rightarrow$ Zippopotam $\rightarrow$ Offline Cities.
     - Upgraded `fetchRoadRoute()` (`routes.googleapis.com/directions/v2:computeRoutes`, `TRAFFIC_UNAWARE` Essentials Tier) with encoded polyline decoding (`decodeGooglePolyline`) and `fetchRoadDistancesMatrix()` (`routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix`, `TRAFFIC_UNAWARE`), retaining OSRM and Haversine fallbacks.
     - Added authenticated `GET /api/preservation/contractors/geocode` endpoint supplying browser key fallback if `.env.local` has not been reloaded yet by `next dev`.
  2. *Interactive Google Maps UI (`src/components/PreservationCrewsMap.tsx`, `src/app/globals.css`):*
     - Replaced Leaflet with Google Maps JS API (`v=weekly`), supporting 4 map styles (`Roadmap`, `Dark Map`, `Satellite`, `Terrain`), custom SVG crew & target markers, dark InfoWindow styling (`.winops-gmap-iw`), stacked highway route polylines, top-10 nearest matrix element cap, and `gm_authFailure` error surfacing.

### [2026-12-02] - Version 2.9.41: Preservation In-Field BDO Exclusion from Need to Assign
- **Author / Agent:** Claude Sonnet / Antigravity IDE
- **Files Affected:** `src/app/api/dashboard/route.ts`, `src/app/(dashboard)/dashboard/page.tsx`, `src/app/api/work-orders/route.ts`, `src/app/(dashboard)/work-orders/page.tsx`, `src/app/api/work-orders/imported-today/route.ts`, `src/app/api/work-orders/[id]/route.ts`, `src/app/api/work-orders/mark-rfo/route.ts`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Updated Preservation **Need to Assign** and **In-Field Submission** workflow rules so once a BDO is assigned to an `In field Submission` or `In field Submitted` work order, it no longer appears in the Need to Assign queue/count (since marking RFO automatically routes it straight to that assigned BDO as `Not in Action` without entering `Need to Assign`):
  1. *Dashboard, Imported Today & Work Orders Queue Scopes:*
     - Restricted `needToAssign`, `needToAssignQueue`, `need_to_assign_count`, and `?filter=need_to_assign` to `(status = 'Need to Assign' OR (status = 'In field Submission' AND assigned_bdo_id IS NULL))`.
     - Routed BDO-assigned `In field Submission` work orders into `inProgress` / `?filter=in_progress` / `in_progress_count` instead.
  2. *RFO, Remark RFO, Assign & Unassign Guards:*
     - Expanded `mark_rfo` and `remark_rfo` in-field detection (`In field Submission`, `In field Submitted`, or `in_field_submitted === 1`) so Preservation WOs with an assigned BDO skip `Need to Assign` and transition straight to `Not in Action`.
     - Permitted pre-RFO BDO assignment/reassignment in both `In field Submission` and `In field Submitted` and preserved those statuses upon BDO unassignment.

### [2026-12-03] - Version 2.9.42: Rebrand Platform Name from WinOps to WinGrow
- **Author / Agent:** Claude Sonnet / Antigravity IDE
- **Files Affected:** `package.json`, `src/app/layout.tsx`, `src/app/(dashboard)/layout.tsx`, `src/app/(dashboard)/reports/page.tsx`, `src/app/(dashboard)/communications/page.tsx`, `src/app/(dashboard)/admin/departments/page.tsx`, `src/app/(dashboard)/admin/llcs/page.tsx`, `src/app/(dashboard)/teams-simulator/page.tsx`, `src/app/api/teams/test-send/route.ts`, `src/app/api/teams/azure-sync/route.ts`, `src/lib/azureTeams.ts`, `src/lib/teamsSyncService.ts`, `src/lib/teamsWatcherService.ts`, `src/lib/ppwAutomationService.ts`, `src/lib/mailer.ts`, `src/lib/geocoding.ts`, `src/lib/quo.ts`, `src/lib/timezone.ts`, `AGENTS.md`, `CLAUDE.md`, `README.md`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Rebranded user-facing UI titles, sidebar header (`WinGrow`), PDF/CSV/XLSX export filenames and headers, Microsoft Teams bot identity (`WinGrow Bot` / `[WinGrow Watcher]`), PPW automation payload attribution (`WinGrow System` / `WinGrow User`), mailer portal text, external User-Agent strings, and platform documentation from **WinOps** to **WinGrow** while preserving backward-compatible `@winops.com` emails, cookies/localStorage keys (`winops_department`, `winops_notif_toasts_muted`), CSS hooks (`.winops-gmap-iw`), and Teams bot ignore rules.

### [2026-12-03] - Version 2.9.43: Background & Unfocused Browser Alerting (Desktop, Sound, Title Flash & Favicon Badge)
- **Author / Agent:** Claude Sonnet / Antigravity IDE
- **Files Affected:** `public/wingrow-icon.svg`, `src/middleware.ts`, `src/app/layout.tsx`, `src/lib/browserAlerts.ts`, `src/contexts/NotificationContext.tsx`, `src/components/NotificationBell.tsx`, `src/app/(dashboard)/notifications/page.tsx`, `src/app/globals.css`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Upgraded the notification system so users receive immediate multi-channel alerts even when the browser is minimized, behind other windows, or on another tab:
  1. *Brand Icon & Alert Engine (`public/wingrow-icon.svg`, `src/app/layout.tsx`, `src/lib/browserAlerts.ts`):* Added WinGrow SVG icon in root metadata and created pure client-side helpers for native OS desktop notifications (`window.Notification`, focus-on-click, `requireInteraction` for urgent alerts), synthesized Web Audio chimes (2-note standard bell & 3-note urgent alert with one-time gesture audio unlock), permission status detection (`granted`/`default`/`denied`/`unsupported`/`insecure`), and dynamic 64x64 Canvas PNG favicons with live red unread count badges.
  2. *Unthrottled Background Polling & Multi-Tab Deduplication (`src/contexts/NotificationContext.tsx`):* Replaced visibility-gated polling with an inline Blob Web Worker 15s ticker (plus fallback interval) and `inFlightRef` guard so minimized tabs continue polling reliably. Added `winops_notif_last_alerted_id_<userId>` `localStorage` deduplication across open tabs, dynamic `(N)` / `(N!)` tab title counts with blinking `🔔 New Alert!` / `🚨 Urgent Alert!` attention flash while hidden/unfocused, `winops_notif_sound_enabled` and `winops_notif_desktop_enabled` persisted preferences, department-switch baseline resets, and `sendTestAlert()`.
  3. *Alert Controls & Diagnostics UI (`NotificationBell.tsx`, `notifications/page.tsx`, `globals.css`):* Added a compact `.notif-alert-bar` inside the bell popover (Enable Desktop CTA, Desktop On/Off, Sound On/Off, `Test` button, and blocked/HTTPS status hints), header controls and dismissible onboarding/blocked banners on `/notifications`, and matching Vanilla CSS classes.

### [2026-12-04] - Version 2.9.44: Preservation Daily Reporting 11-Column Schema & Order
- **Author / Agent:** Claude Sonnet / Antigravity IDE
- **Files Affected:** `src/app/api/reports/daily/route.ts`, `src/app/(dashboard)/reports/daily/page.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Updated the **Daily Operations Reporting** table, sorting, search, and CSV/XLSX exports exclusively for the **Preservation** department to match the requested 11-column specification and order while keeping non-Preservation departments unchanged:
  1. *API Enrichment (`src/app/api/reports/daily/route.ts`):* Exposed `state`, `is_issue`, and `rtv_at` in `dailyWorkOrdersCte` and the final `work_orders` payload, resolving missing `state` values cleanly from property addresses via `extractStateFromAddress()`.
  2. *Preservation 11-Column Table & Exports (`src/app/(dashboard)/reports/daily/page.tsx`):* Ordered columns as `WO Number`, `LLC & Client`, `Work Type`, `Category` (`Ready For Office`, `RTV`, `Need to Assign`, `Issue`), `Date Created`, `RFO Date`, `Due Date`, `Address`, `State`, `Assigned BDO`, and `Status (BDO progress)`, with full column sorting (`useTableSort`), search indexing across `state` and `Category`, and matching Preservation CSV/XLSX exports.

### [2026-12-04] - Version 2.9.45: Minimizable Dashboard Sidebar & Configurable Report Rows-Per-Page (Default 50)
- **Author / Agent:** Claude Sonnet / Antigravity IDE
- **Files Affected:** `src/app/(dashboard)/layout.tsx`, `src/app/globals.css`, `src/app/(dashboard)/reports/daily/page.tsx`, `src/app/(dashboard)/reports/pp/page.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:**
  1. *Collapsible Sidebar Rail (`src/app/(dashboard)/layout.tsx`, `src/app/globals.css`):* Added desktop minimize/expand toggle (`.sidebar-collapse-btn`, `«` / `»`) in the sidebar header persisting state in `localStorage` (`wingrow_sidebar_collapsed`) and syncing `data-sidebar-collapsed="1"|"0"` on `<html>`. Minimized mode collapses the rail to `--sidebar-collapsed` (`72px`), centers nav/sub-item icons with hover tooltips, compacts department switcher & theme toggle/avatar footer, repositions badge counters, and shifts `.notif-popover-panel` cleanly while preserving full drawer behavior on mobile (`<= 768px`).
  2. *Rows-Per-Page Selector (`src/app/(dashboard)/reports/daily/page.tsx`, `src/app/(dashboard)/reports/pp/page.tsx`):* Changed default `pageSize` from `25` to `50` and added an always-visible `Rows:` selector (`10`, `25`, `50`, `100`, `200`) alongside `"Showing X–Y of Z orders"` and page navigation buttons.

### [2026-12-07] - Version 2.9.46: Fix Login HMR Reload Loop & Remove Quick Login Panel
- **Author / Agent:** Claude Sonnet / Antigravity IDE
- **Files Affected:** `next.config.ts`, `src/app/login/page.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:**
  1. *Turbopack Dev Cache Fix (`next.config.ts`):* Disabled Next.js 16 persistent dev filesystem caching (`experimental.turbopackFileSystemCacheForDev: false`) and cleared stale `.next/dev` chunks so Turbopack HMR no longer triggers continuous `type: "restart"` page reload/blinking loops on `/login`.
  2. *Login Screen Cleanup (`src/app/login/page.tsx`):* Removed `handleQuickLogin`, the `Quick Login` demo accounts card, and example credential placeholders from `/login` while keeping portal switching, theme toggle, password visibility toggle, and standard email/password authentication intact.

### [2026-12-07] - Version 2.9.47: Collapsible Sidebar Sub-Menus, Submitted WOs Report & Strict Team LLC Isolation
- **Author / Agent:** Claude Sonnet / Antigravity IDE
- **Files Affected:** `src/app/(dashboard)/layout.tsx`, `src/app/globals.css`, `src/app/api/reports/submitted/route.ts`, `src/app/(dashboard)/reports/submitted/page.tsx`, `src/lib/db.ts`, `src/app/api/llcs/route.ts`, `src/app/api/llcs/[id]/route.ts`, `src/app/(dashboard)/admin/teams/page.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:**
  1. *Collapsible Sidebar Sub-Menus (`layout.tsx`, `globals.css`):* Converted Preservation `Work Orders` and `Reports` sidebar parents into expandable/collapsible toggles with rotating `.nav-chevron` (`▸`), auto-expanding when visiting a child route, and added `📊 Standard Reports` and `✅ Submitted WOs` under `Reports`.
  2. *Submitted Work Orders Report (`/api/reports/submitted`, `/reports/submitted`):* Added dedicated Preservation report listing all submitted WOs (`Submitted`, `Re-Submitted`, `Completion, Submitted Only`, `Completion, Submitted, and Followup`, `Vendor Submitted, Holding Contractor Invoice`, `In field Submitted`) at once by default, with US UTC-5 date-range filtering (`From` / `To` + presets), LLC/Client/BDO/Status filters, 12 sortable columns, `BdoBadge`, `Rows:` selector (`25`–`500` + `All`, default `50`), and CSV/XLSX/Print exports.
  3. *Teams & LLC Department Isolation (`src/lib/db.ts`, `src/app/api/llcs/**`):* Fixed `getCroTeams` `wo_count` so teams with LLCs (Americare, Credence, Edify, etc.) no longer pull all 1,000+ client WOs across unrelated LLCs via `cro_team_clients`, scoped `members`/`teamLlcs`/`teamClients`/`getCroTeamById` strictly to `t.department`, and restricted LLC `assigned_team_id` / unlink `work_orders` updates to the LLC's department.

### [2026-12-08] - Version 2.9.48: Enable All Preservation Change Status Options for BDO Members
- **Author / Agent:** Claude Sonnet / Antigravity IDE
- **Files Affected:** `src/app/(dashboard)/work-orders/[id]/page.tsx`, `src/app/api/work-orders/[id]/route.ts`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Removed role-based hiding and backend blocks on Preservation **Change Status** options for `BDO` members so every assigned Preservation BDO can select and transition across all 18 Preservation statuses (`Submitted`, `Re-Submitted`, `Completion, Submitted Only`, `TETP`, `Waiting For Conjunction`, `No Charge in V360`, `Vendor Submitted, Holding Contractor Invoice`, `Saved & Follow Up`, `Completion, Submitted, and Followup`, `Follow Up`, `Pending RFO`, `In field Submission`, `In field Submitted`, `In Progress`, `Not in Action`, `Need to Assign`, `Issue`, `RTV`) directly in the Change Status modal, including recording `rtv_at` when transitioning to `RTV`.

### [2026-12-09] - Version 2.9.49: Preservation All Work Orders Grouping & Bulk Actions (Assign/Reassign Contractor & Cancel WO)
- **Author / Agent:** Antigravity IDE
- **Files Affected:** `src/lib/db.ts`, `src/app/api/work-orders/route.ts`, `src/app/api/work-orders/bulk/route.ts`, `src/app/(dashboard)/work-orders/page.tsx`, `src/app/(dashboard)/work-orders/[id]/page.tsx`, `src/app/globals.css`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:**
  1. *Schema & Work Orders API (`src/lib/db.ts`, `src/app/api/work-orders/route.ts`):* Added safe `wo_contractors.preservation_contractor_id` migration (`REFERENCES preservation_contractors(id) ON DELETE SET NULL`), exported `setPreservationWoContractor()` syncing `wo_contractors` + `work_orders.vendor_name`/`vendor_phone` in US Time (UTC - 5), enriched `GET /api/work-orders` with `contractor_name`, `contractor_phone`, and `preservation_contractor_id`, and extended `search` to match contractor names.
  2. *Bulk Operations API (`src/app/api/work-orders/bulk/route.ts`):* Created `POST /api/work-orders/bulk` for Preservation supporting `assign_contractor`, `reassign_contractor`, and `cancel` across up to 500 selected WOs with strict department/role/LLC RBAC (`SUPER_ADMIN`/`HOD`/`MANAGER`/`BDO_MANAGER`/`CRO` for contractor operations; management direct cancel and `CRO`/`BDO` cancellation request workflow with management notifications), `wo_history` + `insertWoCommentWithPpwSync` audit logging, and structured `{ succeeded, skipped, message }` reporting.
  3. *Preservation Grouping & Bulk UI (`src/app/(dashboard)/work-orders/page.tsx`, `work-orders/[id]/page.tsx`, `globals.css`):* Added a `Group By` selector beside filters for all Preservation users (`Status`, `LLC Entity`, `Client`, `Assigned BDO`, `Assigned CRO`, `Contractor`, `State`, `Work Type`, `Priority`, `Due Date`, persisted in `localStorage`) with collapsible group headers, count badges, `Expand All`/`Collapse All`, and 50-row incremental expansion; added a sortable `Contractor` column (default pagination `50`), multi-select checkboxes + group-level selection, sticky `.wo-bulk-bar`, searchable Saved Crew + Custom Entry modals for Assign/Reassign Contractor, shared-reason Cancel WO modal, and a `.wo-contractor-badge` on Preservation WO details.

### [2026-12-09] - Version 2.9.50: Preservation Unified CRO Issue vs BDO Issue Workflow & Role-Perspective Lockdown
- **Author / Agent:** Antigravity IDE
- **Files Affected:** `src/lib/db.ts`, `src/app/api/work-orders/[id]/route.ts`, `src/app/api/payments/route.ts`, `src/app/api/work-orders/[id]/phone-sells/route.ts`, `src/app/api/work-orders/route.ts`, `src/app/api/dashboard/route.ts`, `src/app/(dashboard)/dashboard/page.tsx`, `src/app/(dashboard)/work-orders/page.tsx`, `src/app/(dashboard)/work-orders/[id]/page.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Unified **CRO Issue** vs **BDO Issue** classification, resolution, visibility, and strict role-perspective controls across Preservation:
  1. *Classification & Explanation Everywhere:* Extended `WorkOrder.issue_type` to `'Client' | 'CRO' | 'BDO' | null`. Both `Mark Issue` and `Change Status -> Issue` in Preservation now require `issue_type` (`CRO` vs `BDO`) and a mandatory explanation (`>= 3` chars), saving `status = 'Issue'`, `is_issue = 1`, `issue_reason`, `issue_raised_at` (US Time), `issue_raised_by`, prefixed comments (`🚨 [CRO Issue]: ...` / `⚠️ [BDO Issue]: ...`), and CRO notifications for CRO Issues. Legacy unclassified Issues (e.g. `2811644-1`) display a clear `Unclassified` notice with quick Classify (`CRO` / `BDO`) and Solve actions.
  2. *Solve Workflow (`solve_issue`):* Added `solve_issue` (and aligned `resolve_issue` for Preservation `Issue` status) requiring a resolution explanation, changing status directly back to `In Progress` (or `Need to Assign` if unassigned), clearing `issue_type` and `is_issue`, logging history + `✅ [... Solved]: ...` comment, and notifying the assigned BDO when CRO resolves a CRO Issue.
  3. *Role Perspectives & BDO Visibility:*
     - **CRO Issue:** CRO sees ONLY Comments + `✅ Mark Issue as Solved` (locked out of editing address, priority, work type/financials, status changes, cancellations, payment requests, and phone sells both in UI and API). Assigned BDO sees the WO in `/work-orders` and BDO Dashboard (`Issues (BDO & CRO)` queue + stat card) in read-only + comment-only mode to follow up for CRO updates while blocked from working until solved.
     - **BDO Issue:** Stays on BDO's dashboard/list; BDO marks it solved with an explanation to resume `In Progress` immediately.

### [2026-12-10] - Version 2.9.51: Preservation V360 Status Rename & Cumulative Multi-Column Table Sorting
- **Author / Agent:** Antigravity IDE
- **Files Affected:** `src/lib/db.ts`, `src/app/api/dashboard/route.ts`, `src/app/api/work-orders/route.ts`, `src/app/api/reports/daily/route.ts`, `src/app/api/reports/submitted/route.ts`, `src/app/(dashboard)/dashboard/page.tsx`, `src/app/(dashboard)/work-orders/page.tsx`, `src/app/(dashboard)/work-orders/[id]/page.tsx`, `src/app/(dashboard)/reports/page.tsx`, `src/app/(dashboard)/reports/daily/page.tsx`, `src/app/(dashboard)/reports/submitted/page.tsx`, `src/app/globals.css`, `src/lib/tableSort.ts`, `src/components/SortableTh.tsx`, `src/app/(dashboard)/communications/page.tsx`, `src/app/(dashboard)/admin/communications/page.tsx`, `src/app/(dashboard)/admin/llcs/page.tsx`, `src/app/(dashboard)/analytics/page.tsx`, `src/components/ResidentialDevDashboard.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:**
  1. *Status Rename (`"No Charge in V360"` → `"Submitted & No charge on V360"`):* Added safe idempotent SQLite updates in `initializeDb()` (`src/lib/db.ts`) converting `'No Charge in V360'` across `work_orders`, `wo_history`, and `wo_cancellation_requests` to `'Submitted & No charge on V360'`, updated all Preservation status lists, dashboard/daily/submitted report queries & filters, modals, and badge styles (keeping backward-compatible filter normalization for legacy saved filters/URLs).
  2. *Cumulative Multi-Column Table Sorting (`src/lib/tableSort.ts`, `src/components/SortableTh.tsx`, `src/app/globals.css`):* Upgraded `useTableSort`, `useMultiTableSort`, and `SortableTh` from single-column replacement to ordered cumulative multi-column sorting (`nextSortCriteria`, `sortTableItemsByCriteria`). Clicking an unsorted column appends it as a secondary tie-breaker without resetting previously sorted columns; clicking an active column cycles `asc` → `desc` → removes only that column; multi-column priority numbers (`1`, `2`, `3`, …) render cleanly inside `.sort-arrow-btn.multi` across all single-table and multi-table pages.

### [2026-12-10] - Version 2.9.52: Preservation LLC/Client Deactivation & Spam / Failed Imports Quarantine
- **Author / Agent:** Antigravity IDE
- **Files Affected:** `src/lib/spamQueue.ts`, `src/lib/db.ts`, `src/lib/azureTeams.ts`, `src/lib/teamsWatcherService.ts`, `src/app/api/llcs/route.ts`, `src/app/api/llcs/[id]/route.ts`, `src/app/api/clients/route.ts`, `src/app/api/clients/[id]/route.ts`, `src/app/api/work-orders/route.ts`, `src/app/api/work-orders/add/route.ts`, `src/app/api/work-orders/spam/route.ts`, `src/app/api/work-orders/spam/[id]/route.ts`, `src/app/(dashboard)/admin/llcs/page.tsx`, `src/app/(dashboard)/admin/clients/page.tsx`, `src/app/(dashboard)/work-orders/new/page.tsx`, `src/app/(dashboard)/work-orders/spam/page.tsx`, `src/app/(dashboard)/layout.tsx`, `src/app/globals.css`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:**
  1. *LLC & Client Deactivation (Preservation):* Added `active INTEGER NOT NULL DEFAULT 1` to `llcs` and `clients` via safe `PRAGMA table_info` migrations in `initializeDb()`, `?active_only=1` filtering on `GET /api/llcs`, `GET /api/clients`, `GET /api/work-orders/add`, and `New Work Order` (`/work-orders/new`), plus `Deactivate` / `Reactivate` controls, status badges, and `All / Active / Deactivated` filters in `/admin/llcs` and `/admin/clients` for Preservation. Existing WOs for deactivated LLCs/Clients remain fully visible and workable, while new WO additions (`POST /api/work-orders`) and MS Teams/Watcher imports (`azureTeams.ts`, `teamsWatcherService.ts`) are blocked for deactivated entities.
  2. *Spam / Failed Imports Queue (`/work-orders/spam`):* Created `wo_spam_queue`, `src/lib/spamQueue.ts` (best-effort parser supporting `#`-prefixed/alphanumeric WO IDs, WO-like message detection to avoid casual chat noise, deduplication, and automatic resolution on creation), and one-time historical backfill (`wo_spam_backfilled_v1`). Malformed Teams dispatches, unmatched/missing Client or LLC imports, third-party API rejections, and blocked deactivated-entity dispatches are quarantined in `wo_spam_queue`. Added `/api/work-orders/spam`, `/api/work-orders/spam/[id]`, and the `/work-orders/spam` Preservation sidebar submenu page (with live pending badge, Edit & Import modal showing original raw dispatch alongside editable fields mapped to active Clients/LLCs, Save Draft, Dismiss/Restore, and permanent delete).

### [2026-12-11] - Version 2.9.53: Preservation Unique BDO Badge Colors (No Collisions)
- **Author / Agent:** Antigravity IDE
- **Files Affected:** `src/lib/bdoColor.ts`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Resolved duplicate light-mode/hash badge colors across Preservation BDOs (e.g., `Jovan Clarke` and `Kevin Edward` both rendering pale yellow):
  1. *Deduplicated 24-Color Palette:* Replaced repeated light backgrounds (`lightBg`) and yellow/mint/lavender overlaps in `BDO_COLOR_PALETTE` with 24 distinct dual-mode themes (slots `0..11` separated by hue family, slots `12..23` non-overlapping for future BDOs).
  2. *Anchored Preservation BDO Mapping:* Mapped all 12 active Preservation BDO & BDO Manager members (`Robert Nelton`, `Patrick Wilson`, `Andrew Allen`, `Eric Miller`, `Joseph Smith`, `Melvin Luis`, `Kevin Edward`, `Lucas Morgan`, `Chris Hendry`, `Jovan Clarke`, `Michael Carter`, `Aria Anistone`) explicitly to unique slots `0..11` and shifted fallback hashing (`offset = 12`) to unreserved slots `12..23`.

### [2026-12-16] - Version 2.9.54: Preservation Teams WO Parser Fix (#-Prefixed & Pure-Alpha WO IDs) + Watcher Banner & Sender Deduplication
- **Author / Agent:** Antigravity IDE
- **Files Affected:** `src/lib/azureTeams.ts`, `src/lib/teamsWatcherService.ts`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:**
  1. *WO Number Parser Fix (`azureTeams.ts`):* Updated `parseTeamsMessage()` so explicitly labeled WO numbers accept optional leading `#` prefixes and pure-alphabetic codes (length 5–14, e.g. `WO Number: #T0GQ4H7`, `#TGJXZQG`, `TCJNLVY`), stripping `#` while keeping numeric requirements on unlabeled fallbacks so regular chat messages stay ignored.
  2. *Sender Deduplication & Retry Guard (`azureTeams.ts`, `teamsWatcherService.ts`):* Added `formatSenderWithEmail()` to prevent repeated `(email)` suffixes across Teams logs/comments/spam rows, and skipped duplicate `'rejected'` `teams_messages` inserts when `isWatcherRetry` is true.
  3. *Accurate Missing-Client Banner (`teamsWatcherService.ts`):* Updated `runTeamsWatcherOnce()` to populate `missingClientName` / `missingLlcName` only when `unmatchedClient` / `unmatchedLlc` is actually missing rather than flagging unrelated parsing or deactivation errors on `/admin/clients`.
  4. *Past/Present Data Recovery:* Cleaned repeated sender emails & duplicate watcher rows in `teams_messages`, promoted all 10 queued `First Rate` / `ZNZ` WOs (`TCJNLVY`, `TCQ108LB`, `TZITLFB`, `T3564WJB`, `TC15TPCB`, `TRI5JXCB`, `T1P4X3`, `TGJXZQG`, `TUB14VBB`, `T0GQ4H7`) into `Pending RFO`, and refreshed the Teams Watcher state.

### [2026-12-16] - Version 2.9.55: Protocol-Aware Auth Cookie Flags for Production LAN HTTP
- **Author / Agent:** Antigravity IDE
- **Files Affected:** `src/app/api/auth/login/route.ts`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Updated `POST /api/auth/login` to set `secure: isHttps` (checking `x-forwarded-proto` and `request.nextUrl.protocol`) instead of `process.env.NODE_ENV === 'production'` on `auth_token`, `winops_department`, and `winbdo_department` cookies so production `next start` servers accessed over plain HTTP LAN IPs retain login sessions without breaking HTTPS security.

### [2026-12-17] - Version 2.9.56: Preservation All Work Orders Work Type Filter
- **Author / Agent:** Antigravity IDE
- **Files Affected:** `src/app/(dashboard)/work-orders/page.tsx`, `src/app/api/work-orders/route.ts`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:**
  1. *Work Type Dropdown (`work-orders/page.tsx`):* Added a Preservation-only **Work Type** `<select>` filter alongside the existing LLC, Client, BDO, State, and Priority filters, populated from canonical `WORK_ORDER_TYPES` plus any custom case-insensitively deduplicated `work_type` values seen in loaded Preservation work orders.
  2. *API NULL-Fallback Parity (`api/work-orders/route.ts`):* Updated `GET /api/work-orders` `work_type` filtering to coalesce empty/NULL `wo.work_type` values to `'Bid Request'` so filtering by `Bid Request` matches what is displayed in the table.

### [2026-12-17] - Version 2.9.57: Preservation Spaced-Hyphen WO Suffix Parser Fix (`- 1`, `- BA`) & Child Linking
- **Author / Agent:** Antigravity IDE
- **Files Affected:** `src/lib/spamQueue.ts`, `src/lib/azureTeams.ts`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:**
  1. *Spaced-Hyphen Suffix Parsing (`spamQueue.ts`, `azureTeams.ts`):* Added shared `normalizeParsedWoNumber()` and updated explicit WO header regexes to match horizontal-whitespace spaced-hyphen suffixes on the same line (e.g., `EPHG3961 - 1` → `EPHG3961-1`, `EPHG4100 - BA` → `EPHG4100-BA`, `227872 - BWM 4` → `227872-BWM 4`) without stopping at the space before `-` and without crossing newlines or matching subsequent `Field:` labels.
  2. *Alphanumeric Child WO Linking (`azureTeams.ts`):* Broadened `childMatch` in `ingestSingleWO()` to `/^(.+?)[-_](?:[cC])?([A-Za-z0-9]{1,8})$/` so alphanumeric child suffixes like `EPHG4100-BA` link `parent_wo_id` to their parent WO.
  3. *Data Recovery (`winbdo.db`):* Restored parent WOs `EPHG3961` (`1868`) and `EPHG4100` (`1811`) overwritten by the truncated parse, and created child WOs `EPHG3961-1` (`2089`) and `EPHG4100-BA` (`2090`) in `Pending RFO`.

### [2026-12-18] - Version 2.9.58: Preservation Imported Today Discounted Approval Column
- **Author / Agent:** Antigravity IDE
- **Files Affected:** `src/app/api/work-orders/imported-today/route.ts`, `src/app/(dashboard)/work-orders/imported-today/page.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:**
  1. *API Discount Enrichment (`api/work-orders/imported-today/route.ts`):* Joined `llc_client_discounts` and `llcs.discount_rate` to compute `llc_discount_rate` and `discounted_approval_amount` (`invoice_amount * (1 - rate / 100)`) per Preservation work order plus `stats.totalDiscountedApprovalAmount`.
  2. *Imported Today Table & Export (`work-orders/imported-today/page.tsx`):* Added a sortable **DISCOUNTED APPROVAL** column beside **APPROVAL AMT** (showing formatted discounted value and `(-X%)` rate badge), updated the `TOTAL APPROVAL VALUE` KPI card to show total discounted approval, and included `Discount Rate (%)` + `Discounted Approval` in CSV exports.

### [2026-12-19] - Version 2.9.59: Preservation All Work Orders Selection-Safe Clicks, Cross-Search Selection & CSV/XLSX Export
- **Author / Agent:** Antigravity IDE
- **Files Affected:** `src/app/(dashboard)/work-orders/page.tsx`, `src/app/globals.css`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:**
  1. *Selection-Safe Navigation (`work-orders/page.tsx`):* Enabled checkbox selection for all Preservation users. When one or more checkboxes are selected, plain left-clicks on rows or WO numbers no longer navigate in the current tab; users can still open any WO in a new tab via Ctrl/Cmd+Click, middle-click, or right-click. With zero selections, clicking behaves normally.
  2. *Persistent Cross-Search & Cross-Page Selection (`work-orders/page.tsx`):* Replaced `selectedIds` pruning with a persistent `selectedMap: Map<number, WorkOrder>` so selections survive searches, filters, and page changes. Added `(X outside current view)` indicator and a **`View Selected (N)` / `Back to All Results`** toggle inside `.wo-bulk-bar`.
  3. *CSV & XLSX Export (`work-orders/page.tsx`, `globals.css`):* Added a header **`📥 Export ▾`** dropdown (plus quick XLSX/CSV buttons in `.wo-bulk-bar`) supporting export of **Selected**, **Current List**, or **All Existing Preservation Work Orders** (fetching full unfiltered list on demand when filters are active) using `xlsx` (`XLSX.writeFile` for `.xlsx`, UTF-8 BOM CSV download for `.csv`).

### [2026-12-19] - Version 2.9.60: Next.js Security Upgrade (16.4.3 → 16.5.3)
- **Author / Agent:** Antigravity IDE
- **Files Affected:** `package.json`, `package-lock.json`, `next.config.ts`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Upgraded `next` in place from `16.4.3` to `16.5.3` to resolve the published Next.js security advisory flagged during `npm run build` (`SecurityFatalError`), added `experimental.agentUpgrade: 'security'` in `next.config.ts` (preserving `turbopackFileSystemCacheForDev: false`), and verified `npx tsc --noEmit && npm run build` exits `0` with all 87 static pages generated cleanly.

### [2026-12-19] - Version 2.9.61: Block Preservation BDO from Cancelling or Requesting Cancellation of Work Orders
- **Author / Agent:** Antigravity IDE
- **Files Affected:** `src/app/api/work-orders/[id]/route.ts`, `src/app/api/work-orders/bulk/route.ts`, `src/app/(dashboard)/work-orders/[id]/page.tsx`, `src/app/(dashboard)/work-orders/page.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Blocked Preservation `BDO` users (`role === 'BDO'`) from directly cancelling or requesting cancellation of work orders across single/bulk APIs and UI surfaces while keeping `SUPER_ADMIN`, `HOD`, `MANAGER`, `BDO_MANAGER`, and `CRO` (request only) unchanged and keeping Preservation BDO multi-select XLSX/CSV export intact:
  1. *Single WO API (`src/app/api/work-orders/[id]/route.ts`):* Rejected Preservation `BDO` in `case 'cancel'` with HTTP `403` and restricted `canRequestCancel` to `CRO`, non-Preservation `BDO`, or RD users.
  2. *Bulk WO API (`src/app/api/work-orders/bulk/route.ts`):* Rejected `BDO` immediately with HTTP `403` in `action === 'cancel'` and removed the unreachable per-WO `isBdo` skip branch.
  3. *WO Detail & List UI (`work-orders/[id]/page.tsx`, `work-orders/page.tsx`):* Hid `Request Cancellation` / `Cancel Work Order` and guarded `handleChangeStatus` + modal render for Preservation `BDO` on the detail page; removed `'BDO'` from `canBulkCancel` and added role guards in `openBulkModal` while keeping `showBulkSelect` enabled for XLSX/CSV export.

### [2026-12-21] - Version 2.9.62: Residential Development Light Mode Contrast & Accent Text Tokens
- **Author / Agent:** Antigravity IDE
- **Files Affected:** `src/app/globals.css`, `src/components/RdPipelineTracker.tsx`, `src/components/ResidentialDevDashboard.tsx`, `src/app/(dashboard)/rd/contractors/page.tsx`, `src/app/(dashboard)/rd/permits/page.tsx`, `src/app/(dashboard)/work-orders/[id]/page.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Fixed invisible/low-contrast text in Light Mode across Residential Development views (including the `"Residential Development Workflow Pipeline"` heading, active stage label in the 6-stage stepper, all hardcoded `#fff`/`rgba(255,255,255,0.6)` headings and labels, and dark-only pastel text colors) while keeping Dark Mode appearance identical:
  1. *Theme-Aware Accent Text Tokens (`src/app/globals.css`):* Added 16 `--text-*` custom properties under `:root` (luminous Dark Mode tones) and `[data-theme="light"]` / `.theme-light` (high-contrast Light Mode tones).
  2. *RD Pipeline, Dashboard, Contractors, Permits & Shared WO Detail:* Replaced hardcoded `#fff` and dark-only pastel foreground `color:` hexes with `var(--text-primary)` / `var(--text-secondary)` / `var(--text-*)`, added `stage.textColor` for Residential Kanban column header count badges (preserving `stage.color` hex for borders/solid buttons), and replaced dark-only white-alpha borders/backgrounds with `--tint-border` / `--tint-card-bg` / `--tint-badge-bg`.

### [2026-12-21] - Version 2.9.63: Brand Text Cleanup (`WinGrow`) & Residential Single Common PPW PUSH Webhook
- **Author / Agent:** Antigravity IDE
- **Files Affected:** `src/lib/ppwAutomationService.ts`, `src/app/api/rd/ppw-webhook/route.ts`, `src/app/(dashboard)/rd/ppw-webhook/page.tsx`, `src/app/(dashboard)/layout.tsx`, `src/app/api/work-orders/[id]/comments/route.ts`, `src/app/api/work-orders/[id]/comments/retry-ppw/route.ts`, `src/app/api/work-orders/[id]/route.ts`, `src/app/api/rd/stage-reverts/route.ts`, `src/lib/mailer.ts`, `src/components/RdPipelineTracker.tsx`, `src/app/(dashboard)/admin/api-urls/page.tsx`, `src/app/(dashboard)/admin/communications/page.tsx`, `src/app/(dashboard)/analytics/page.tsx`, `src/lib/aiAnalyticsService.ts`, `src/lib/stateParser.ts`, `src/lib/workOrderTypes.ts`, `src/lib/geocoding.ts`, `src/lib/spamQueue.ts`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:**
  1. *Brand Text Cleanup (`WinBDO` / `WinOps` → `WinGrow`):* Renamed remaining user-facing strings, AI prompt labels, CSV export default filename, and code comments to `WinGrow` while preserving `winbdo.db`, `winbdo.service`, cookies, `localStorage` keys, seeded DB emails, default API key, CSS classes, and Teams bot filters.
  2. *Residential Single Common PPW PUSH Webhook:* Added `getRdPpwAutomationConfig()` and `isPpwAutomationEnabledForWo()` in `ppwAutomationService.ts` using isolated `system_settings` keys (`rd_ppw_automation_enabled`, `rd_ppw_automation_webhook_url`, `rd_ppw_automation_api_key`), enriched outbound payloads with `client_name` and `rd_stage`, scoped failure notifications/queue filtering/logs by department, and wired all manual and workflow/system Residential comment paths through `insertWoCommentWithPpwSync`. Added RBAC-protected `GET/POST /api/rd/ppw-webhook`, department/comment ownership validation on `retry-ppw`, the `⚡ PPW Webhook` sidebar item under Residential Dev, and the `/rd/ppw-webhook` management page (Vanilla CSS, Light/Dark compatible).

### [2026-12-21] - Version 2.9.64: Restrict Residential PPW Webhook Menu, Page & API to HOD Only
- **Author / Agent:** Antigravity IDE
- **Files Affected:** `src/app/(dashboard)/layout.tsx`, `src/app/(dashboard)/rd/ppw-webhook/page.tsx`, `src/app/api/rd/ppw-webhook/route.ts`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Changed Residential `⚡ PPW Webhook` sidebar visibility, `/rd/ppw-webhook` page guard, and `/api/rd/ppw-webhook` RBAC check from `isAdmin()` to `isHod()` so only the Residential Development **HOD** (and platform-level `SUPER_ADMIN`) can see or manage it — hiding it from `MANAGER`, `BDO_MANAGER`, `CRO`, `BDO`, `ACCOUNTS`, and `OFFICER` accounts.

### [2026-12-22] - Version 2.9.65: Fix Residential Idle & Stage Timer +5h Timezone Bug (US Time UTC-5)
- **Author / Agent:** Antigravity IDE
- **Files Affected:** `src/components/RdPipelineTracker.tsx`, `src/components/ResidentialDevDashboard.tsx`, `src/app/api/rd/stage-reverts/route.ts`, `src/app/api/work-orders/[id]/route.ts`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Fixed the **+5-hour inflation** on Residential Development live timers (e.g. `SCCVB50A97B7-5` imported `Dec 21, 2026, 11:37 AM EST` showing `7h 17m` instead of `2h 17m`):
  1. *Timer Parsing (`RdPipelineTracker.tsx`, `ResidentialDevDashboard.tsx`):* Replaced `fromIso + 'Z'` in `formatDuration()` with `parseUsEasternToEpochMs()` from `src/lib/timezone.ts` so bare US Eastern (`UTC - 5`) SQLite timestamps are no longer misinterpreted as UTC.
  2. *Display & Write Standardization:* Replaced raw `new Date(...).toLocaleString()` / `toLocaleTimeString()` / `toLocaleDateString()` calls in both RD components with `formatUtcMinus5DateTime` / `formatUsEasternParts` / `formatUtcMinus5Date` / `getUtcMinus5DateStr`, and updated UTC `datetime('now')` writes in `src/app/api/rd/stage-reverts/route.ts` and `assigned_team_id` in `src/app/api/work-orders/[id]/route.ts` to `datetime('now', '-5 hours')`.

### [2026-12-22] - Version 2.9.66: Residential HOD/Manager Full WO Edit & New RD-Only Fields (`resident_info`, `wo_item_details`)
- **Author / Agent:** Antigravity IDE
- **Files Affected:** `src/lib/db.ts`, `src/app/api/work-orders/route.ts`, `src/app/api/work-orders/[id]/route.ts`, `src/app/api/work-orders/[id]/children/route.ts`, `src/app/api/work-orders/add/route.ts`, `src/app/api/admin/api-urls/route.ts`, `src/app/(dashboard)/admin/api-urls/page.tsx`, `src/app/(dashboard)/work-orders/new/page.tsx`, `src/app/(dashboard)/work-orders/[id]/page.tsx`, `src/components/RdPipelineTracker.tsx`, `src/components/ResidentialDevDashboard.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:**
  1. *New Residential-Only Columns & API Support:* Added safe `PRAGMA table_info` migrations for `work_orders.resident_info` and `work_orders.wo_item_details` (`TEXT DEFAULT NULL`), wired both strictly for `RESIDENTIAL_DEVELOPMENT` in `POST /api/work-orders` / `POST /api/work-orders/add` (accepting string or JSON object/array with aliases `residentInfo`/`resident_information` and `woItemDetails`/`item_details`/`wo_items`), inherited `resident_info` on child RD WOs, and updated `GET /api/work-orders/add` + `/admin/api-urls` docs.
  2. *Full Edit Permission for RD HOD & Manager:* Tightened `update_details` in `PUT /api/work-orders/[id]` strictly to `isHodOrManager` (`HOD`, `MANAGER`, `BDO_MANAGER`, `SUPER_ADMIN`) — including post-closure/cancelled override — and expanded it to edit all RD fields (`rd_stage` synced with `status`, `assigned_team_id`, `assigned_cro_id` synced with `wo_cro_assignments`, `vendor_name`/`vendor_phone`, `resident_info`, `wo_item_details`, `resident_name`/`phone`/`status`/`notes`, `scheduled_date`/`time`, `photos_count`/`notes`, `qc_notes`, `invoice_notes`, `is_onsite_job`/`onsite_notes`, `ecd_date`/`comment`, `material_cost`, `client_pay_date`/`type`/`notes`, `child_scope`).
  3. *UI Surfaces:* Added RD-only **Resident Info** & **WO Item Details** inputs on `/work-orders/new`, a dedicated card + full RD **Edit Work Order Details** modal + `?edit=1` auto-open support on `/work-orders/[id]`, a read-only summary inside `RdPipelineTracker`, and an **`✏️ Edit All Info`** link in the `ResidentialDevDashboard` modal header for HOD/Manager.

### [2026-12-22] - Version 2.9.67: Remove Duplicate Resident Info & WO Item Details Card on RD WO Detail Page
- **Author / Agent:** Antigravity IDE
- **Files Affected:** `src/app/(dashboard)/work-orders/[id]/page.tsx`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:** Removed the duplicate standalone `🏡 Resident Info & WO Item Details` card above `RdPipelineTracker` on `/work-orders/[id]` so both fields render **once** inside `RdPipelineTracker` (covering both the full WO detail page and the `/dashboard` modal), while keeping the full RD **Edit Work Order Details** modal untouched.

### [2026-12-22] - Version 2.9.68: Residential "Invoiced Amount to Client" & Closed-Stage HOD/Manager Permission
- **Author / Agent:** Antigravity IDE
- **Files Affected:** `src/lib/db.ts`, `src/lib/rdFinancialEditTypes.ts`, `src/lib/rdFinancialEdits.ts`, `src/components/RdFinancialEditRequests.tsx`, `src/app/api/work-orders/route.ts`, `src/app/api/work-orders/[id]/route.ts`, `src/components/RdPipelineTracker.tsx`, `src/app/(dashboard)/work-orders/[id]/page.tsx`, `src/components/ResidentialDevDashboard.tsx`, `src/app/(dashboard)/work-orders/new/page.tsx`, `scripts/test-rd-financial-edits.cjs`, `PROJECT_KNOWLEDGE_BASE.md`
- **Summary:**
  1. *Default-to-Approval Mirroring (`client_invoice_amount`):* Backfilled unset RD `client_invoice_amount` values from `invoice_amount`, defaulted RD creation (`POST /api/work-orders`) to `invoice_amount` unless explicitly provided, and auto-synced `client_invoice_amount` whenever `invoice_amount` is updated (unless already customized). Updated `submit_and_close` to persist `client_invoice_amount` separately without overwriting `invoice_amount`.
  2. *Closed-Stage Change with HOD/Manager Permission:* Safely rebuilt `rd_financial_edit_requests` CHECK constraint to include `'client_invoice_amount'` (preserving all existing rows) so CROs can request post-closure changes for HOD/Manager approval, added direct `update_rd_client_invoice` action for HOD/Manager (403 for CRO), and added inline `✏️ Change Amount` (HOD/Manager) + `📋 Request Change` (CRO) controls in Stage 6 (Closed) of `RdPipelineTracker`.
  3. *UI Labels & Tests:* Displayed `Invoiced Amount to Client` with `Same as Approval` / `Adjusted` badges on `RdPipelineTracker` Stage 5 & 6, `/work-orders/[id]`, and `ResidentialDevDashboard` Closed views; added `client_invoice_amount` regression test in `scripts/test-rd-financial-edits.cjs`.
