# PharmaDesk Rx — Offline-First Pharmacy POS & Inventory ERP

> **5-Second Mouse-Free Pharmacy Counter POS & 33,300+ Bangladeshi Medicine Catalog** — Engineered by **[Mehedi IT Solution](https://mehediit.com)** (`mehediit.com`).

[![React 19](https://img.shields.io/badge/React-19.3-61DAFB?style=flat-square&logo=react&logoColor=0F172A)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.0-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?style=flat-square&logo=cloudflare&logoColor=white)](https://workers.cloudflare.com/)
[![Cloudflare D1](https://img.shields.io/badge/Database-D1%20SQLite-0051C3?style=flat-square&logo=sqlite&logoColor=white)](https://developers.cloudflare.com/d1/)
[![Offline-First PWA](https://img.shields.io/badge/PWA-100%25%20Offline--First-7C3AED?style=flat-square)](https://web.dev/progressive-web-apps/)
[![CI/CD](https://img.shields.io/badge/CI%2FCD-GitHub%20Actions-2088FF?style=flat-square&logo=githubactions&logoColor=white)](https://github.com/mehedi-it/pharmadesk-rx/actions)

### Live Production Demo & 1-Click HR Access

- **Live Production URL:** **[https://pharmadesk-rx.mehedi-it-solution.workers.dev/](https://pharmadesk-rx.mehedi-it-solution.workers.dev/)**
- **Public Source Repository:** **[https://github.com/mehedi-it/pharmadesk-rx](https://github.com/mehedi-it/pharmadesk-rx)**

The root entry (`/`) opens directly on the **Unified Royal Purple Login Gate** with **1-Click Demo Role Login** buttons and staff PIN access (`1234`):

| Role | Demo PIN | Access Scope & Capabilities |
| :--- | :--- | :--- |
| **Admin / Owner** | `1234` | Full POS, Profit Margin Analytics, Staff CRUD, Recovery Key, Settings & JSON Backup |
| **Pharmacist** | `1111` | High-Speed POS Counter, Generic Substitute Lookup, Stock-In & Expiry Alerts |
| **Cashier / Staff** | `2222` | Counter Sales, Baki / Customer Due Collection & 58mm/80mm Thermal Receipt Printing |

---

## Executive Summary & Target Audience

**Target Audience:** Retail pharmacies, model medicine shops, hospital dispensaries, and pharmaceutical distributors across Bangladesh.

Busy medicine counters cannot wait on cloud round-trips while customers queue for prescriptions. **PharmaDesk Rx** pre-loads **33,300+ deduplicated Bangladeshi medicines across 224 manufacturers** into **Dexie.js IndexedDB** and a **`<1ms` synchronous RAM search index**, enabling mouse-free 5-second POS billing, instant generic-to-brand substitute matching, and compact 58mm/80mm thermal receipt printing—even with zero internet.

---

## Core Modules & Feature Matrix

| Module | Key Capabilities |
| :--- | :--- |
| **Mouse-Free POS (`Alt+2`)** | `<1ms` RAM search across 33,300+ medicines, strip/piece unit math, prescription calculator, barcode & held bills |
| **Medicine Catalog (`Alt+3`)** | Canonical strength/manufacturer deduplication (`duplicateGuard`), rack locations, generic substitute finder |
| **Stock-In & Alerts (`Alt+4/5`)** | Batch-level TP/MRP tracking, direct stock edit, 60-day expiry warnings & low-stock reorder alerts |
| **Baki & Supplier Ledger (`Alt+6`)** | Customer credit (`Baki`) accounts, partial repayment history, SR/manufacturer payable tracking |
| **Thermal Receipt & Reports** | Ultra-compact 58mm/80mm thermal print CSS, daily cash book, profit/cost analytics & bilingual (`EN` / `বাং`) toggle |
| **Offline Sync & Security** | 5-minute batched `D1.batch()` outbox sync, offline PIN recovery key & 1-click JSON backup/restore |

---

## Why Choose PharmaDesk Rx? (vs. Traditional Software)

| Capability | Traditional Pharmacy POS | PharmaDesk Rx Edge PWA |
| :--- | :--- | :--- |
| **Search Speed (33k+ Drugs)** | 500ms–2s SQL `LIKE` lag | **`<1ms` Synchronous RAM Index** (0 network calls per keystroke) |
| **Duplicate Prevention** | Messy duplicate entries (`Napa500` vs `Napa 500mg`) | **Canonical Normalizer & Duplicate Guard** across 224 BD manufacturers |
| **Offline POS Continuity** | Stops billing when broadband drops | **100% Offline-First PWA** (Workbox + Dexie.js IndexedDB) |
| **Cloud Hosting Cost** | Paid VPS / local SQL Server maintenance | **`$0/mo` Cloudflare Free Tier** (CDN-cached seed + batched `D1.batch()`) |
| **Disaster Recovery** | Manual USB database copies | **1-Click Full JSON Backup & Restore** in Staff & Settings |

---

## System & Offline-First Sync Architecture

```mermaid
flowchart LR
    UI["React 19 Keyboard POS UI"] <--> RAM["<1ms RAM FastSearch Index (33k+ BD Drugs)"]
    RAM <--> IDB["Dexie.js IndexedDB Mirror + sync_queue Outbox"]
    SW["Workbox Service Worker (App Shell + Seed Cache)"] --> UI
    IDB -- "5-Min Batched Flush / Online Event / Sync Now" --> API["POST /api/sync (Hono Edge Worker)"]
    API --> D1["Single-Transaction env.DB.batch() -> Cloudflare D1 SQLite"]
```

---

## End-to-End CI/CD & Deployment Pipeline

```mermaid
flowchart LR
    DEV["Developer Commit"] --> GH["GitHub main Branch"]
    GH --> ACT["GitHub Actions (Node 22)"]
    ACT --> TC["npm run typecheck (tsc -b --noEmit)"]
    TC --> BUILD["npm run build (Vite 8 + Workbox PWA)"]
    BUILD --> MIG["wrangler d1 migrations apply --remote"]
    MIG --> DEPLOY["wrangler deploy -> Cloudflare Edge Network"]
    DEPLOY --> PWA["Installable PWA Clients (Counter PC / Tablet / Mobile)"]
```

---

## Complete Technical Stack & Folder Structure

- **Frontend:** React 19, TypeScript 7, Vite 8, Tailwind CSS v4, Lucide Icons, `vite-plugin-pwa` (Workbox)
- **Offline Storage & Sync:** Dexie.js 4 (`pharmadesk_rx_db`), `fastSearch.ts` RAM index, `duplicateGuard.ts`, 5-minute batched outbox sync, JSON backup/restore
- **Edge Backend:** Hono 4 on Cloudflare Workers, Cloudflare D1 (SQLite)

```text
PharmaDesk-Rx/
├── .github/workflows/deploy.yml   # Automated Node 22 CI/CD + D1 migrations
├── migrations/                    # Indexed D1 SQLite pharmacy schema
├── public/data/medicines_seed.json# CDN-cached 33.3k+ BD medicine catalog
├── worker/index.ts                # Hono API + /api/sync single-transaction D1.batch()
└── src/
    ├── context/AppContext.tsx     # 5-min batched sync, online/offline & PWA install state
    ├── db/                        # localDb.ts (Dexie) + fastSearch.ts (<1ms RAM)
    ├── lib/                       # syncEngine.ts, normalizer.ts, duplicateGuard.ts
    └── pages/                     # LoginPage, Dashboard, PosPage, Medicines, Purchase, Alerts, Ledgers, Reports, Settings
```

---

## Local Development & Deployment Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Typecheck & build production PWA bundle
npm run typecheck
npm run build

# 3. Apply D1 multi-tenant migrations & deploy to Cloudflare Workers
npx wrangler d1 execute pharmadesk_db --remote --file=./migrations/0003_multi_tenant.sql --yes
npx wrangler deploy
```

---

## Multi-Tenant SaaS Deployment & Operations

- **Environment Variables & Bindings (`wrangler.toml`):**
  - `DB` (Cloudflare D1 binding `pharmadesk_db`)
  - `ASSETS` (Cloudflare Workers Static Assets)
  - `JWT_SECRET` (optional Cloudflare secret via `npx wrangler secret put JWT_SECRET` for HMAC-SHA256 tokens)
  - `R2_ARCHIVE` (optional R2 bucket binding for 18-month historical archival via `worker/r2Archive.ts`)
- **Free-Tier Budget Calculator:** Run `npx tsx scripts/budget-calculator.ts` (see [docs/free_tier_budget.md](docs/free_tier_budget.md)) to verify 50 shops × 3 devices × 300 sales/day stays under 70% of Cloudflare's 100k/day D1 row-write limit.
- **Adding a New Shop:**
  1. Configure `SUPER_ADMIN_EMAIL` and `SUPER_ADMIN_PASSWORD_HASH` (SHA-256 hex) as Cloudflare Worker secrets (`npx wrangler secret put SUPER_ADMIN_EMAIL` and `npx wrangler secret put SUPER_ADMIN_PASSWORD_HASH`).
  2. Open `/super-admin/login`, sign in, create a shop with a unique **Shop Code**, and select **Lite**, **Standard**, or **Pro**.

## How the Demo Works and How to Reset It
- **Public Entry Points:** Visit `/demo` (or click **Try Live Demo (No Login)** on `/login`) to launch the POS immediately without an account, or `/demo/super-admin` for the read-only Super-Admin preview.
- **Complete Isolation:** Demo mode uses a dedicated client-only IndexedDB database (`pharmadesk_demo`) and `pharmadesk_demo_*` storage keys. Sync, auth, D1, backups, exports, and printing are blocked in demo mode.
- **Role & Plan Switching:** Use the top purple demo banner to switch live between **Owner**, **Manager**, and **Salesperson**, or toggle **Lite / Standard / Pro** plans.
- **Resetting the Demo:** Click **Reset demo** in the top demo banner at any time to wipe `pharmadesk_demo` and re-seed fresh sample data (300 medicines, 40 sales, 5 baki customers, 2 suppliers, expiry buckets, and 1 pending cancel request).
- **Releasing Updates Safely:**
  1. Run `npx vitest run` and `npm run build` before `npm run deploy`.
  2. Keep sync payloads backward-compatible (`applied_ops` + additive D1 migrations only).

---

## Engineering & Brand Credits

- **Built & Maintained by:** **[Mehedi IT Solution](https://mehediit.com)** | Hotline: `01788326333`
- **Lead Architect:** **[Md Mehedi Sheikh](https://github.com/mdmehedisheikh)**
