# PharmaDesk Rx — Offline-First Pharmacy Management & POS Software

> An offline-first PWA pharmacy management, counter POS, FEFO batch & expiry tracking, and D1 cloud-sync web software application. Designed and developed by Mehedi It Solution (https://mehediit.com | Hotline: 01788326333) with clean, lightweight architecture, mobile-first responsiveness, white-label branding, and modern Cloudflare serverless compatibility.
>
> 🔗 **Live Cloudflare Production Demo:** [https://pharmadesk-rx.mehedi-it-solution.workers.dev](https://pharmadesk-rx.mehedi-it-solution.workers.dev)

---

## Project Overview

PharmaDesk Rx is an offline-first pharmacy point-of-sale and inventory control platform engineered for Bangladeshi retail pharmacies. It combines instant local IndexedDB (Dexie) counter billing with background Cloudflare D1 synchronization, ensuring uninterrupted sales even during internet outages.

Built with React 19, TypeScript, Vite PWA, Tailwind CSS v4, Hono API, and Cloudflare Workers + D1, PharmaDesk Rx includes a 33,000+ Bangladeshi medicine catalog, FEFO batch and expiry alerts, 58mm/80mm thermal receipt printing, bKash/Nagad reconciliation, and customer Baki ledgers.

---

## Target Audience

- **Retail** — Independent retail pharmacies and medicine corners
- **Chain** — Multi-branch pharmacy chains requiring centralized D1 cloud sync
- **Hospital** — Hospital and diagnostic center in-house dispensaries
- **Wholesale** — Wholesale medicine distributors and stockists
- **Healthcare** — Healthcare POS consultants and medical software vendors

---

## Core Capabilities & Key Features

- Offline-first counter POS powered by IndexedDB (Dexie) with background Cloudflare D1 sync
- 33,300+ Bangladeshi brand and generic medicine catalog with canonical strength/manufacturer deduplication
- FEFO (First Expired, First Out) batch & expiry tracking with low-stock alerts
- Ultra-compact 58mm / 80mm thermal receipt printing, barcode/QR scanning, and Baki customer ledger
- Built with React 19, TypeScript, Vite PWA, Tailwind CSS v4, Hono, and Cloudflare Workers + D1

---

## 1-Click HR Demo Roles

Visit the [Live Cloudflare Production Demo](https://pharmadesk-rx.mehedi-it-solution.workers.dev) and use the **1-Click Demo Role Login** or **Quick Staff PIN Switch** on the sign-in screen:

- **Owner / Admin** (`admin@dhakacare.com`) — Full Pharmacy ERP, Sync & Staff Management
- **Pharmacist** — Medicine Dispensing, FEFO Stock & Catalog Management
- **Cashier** — Counter POS Billing, Thermal Receipts & Baki Payments

---

## Installation & Setup

1. Clone the repository and install dependencies with `npm.cmd install`.
2. Apply local D1 database migrations with `npm.cmd run db:migrate:local`.
3. Start the local development server with `npm.cmd run dev` (or `npm.cmd run dev:worker`).
4. Build and deploy to Cloudflare Workers with `npm.cmd run deploy`.

---

## Technical Specifications & Compatibility

- **Modern Cloud Architecture:** Serverless Cloudflare Workers, D1 SQL, React 19, Vite PWA, Hono
- **Responsive Standard:** Mobile-first, fluid typography, offline-first PWA, cross-browser compatibility
- **Lead Developer & Maintainer:** [@mdmehedisheikh](https://github.com/mdmehedisheikh)
- **Repository & Code Owner:** [@mehedi-it](https://github.com/mehedi-it)

---

## Author & Commercial Support

- **Author & Copyright:** Copyright © **Mehedi It Solution** ([https://mehediit.com](https://mehediit.com)). All rights reserved.
- **Official Website:** [https://mehediit.com](https://mehediit.com)
- **Product & Commercial Hotline:** +880 1788-326333
- **Primary Contributor:** [mdmehedisheikh](https://github.com/mdmehedisheikh) (`68647438+mdmehedisheikh@users.noreply.github.com`)
- **Technical Support:** Dedicated white-label customization and commercial support available via Mehedi It Solution.
