-- PharmaDesk Rx Multi-Tenant SaaS Migration (0003_multi_tenant.sql)
-- Optimized for Cloudflare D1 Free Tier: minimal (shop_id, server_seq) indexes, compact sales.items_json

CREATE TABLE IF NOT EXISTS shops (
  id TEXT PRIMARY KEY,
  shop_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  name_bn TEXT DEFAULT '',
  address TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  dgda_license TEXT DEFAULT '',
  plan TEXT NOT NULL DEFAULT 'standard' CHECK(plan IN ('lite', 'standard', 'pro')),
  shop_features TEXT NOT NULL DEFAULT '{}',
  billing_status TEXT NOT NULL DEFAULT 'active' CHECK(billing_status IN ('active', 'grace', 'suspended')),
  trial_ends_at TEXT,
  daily_write_count INTEGER NOT NULL DEFAULT 0,
  daily_write_date TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL,
  device_prefix TEXT NOT NULL,
  name TEXT DEFAULT '',
  app_version TEXT DEFAULT '1.0.0',
  last_sync_at TEXT,
  last_server_seq INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_devices_shop ON devices(shop_id);

CREATE TABLE IF NOT EXISTS shop_seq (
  shop_id TEXT PRIMARY KEY,
  current_seq INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS shop_medicine_overrides (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL,
  medicine_id TEXT NOT NULL,
  composite_key TEXT DEFAULT '',
  brand_name TEXT DEFAULT '',
  generic_name TEXT DEFAULT '',
  strength TEXT DEFAULT '',
  dosage_form TEXT DEFAULT 'Tablet',
  manufacturer_name TEXT DEFAULT '',
  pack_size TEXT DEFAULT '10x10',
  pieces_per_strip INTEGER NOT NULL DEFAULT 10,
  strips_per_box INTEGER NOT NULL DEFAULT 10,
  mrp_per_strip REAL NOT NULL DEFAULT 0,
  mrp_per_piece REAL NOT NULL DEFAULT 0,
  rack_location TEXT DEFAULT '',
  reorder_level_strips INTEGER NOT NULL DEFAULT 5,
  is_custom INTEGER NOT NULL DEFAULT 0,
  server_seq INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_overrides_shop_seq ON shop_medicine_overrides(shop_id, server_seq);

-- Field-level cost hiding: only pulled by Owner or permitted Manager
CREATE TABLE IF NOT EXISTS shop_batch_costs (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  tp_per_strip REAL NOT NULL DEFAULT 0,
  server_seq INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_batch_costs_shop_seq ON shop_batch_costs(shop_id, server_seq);

CREATE TABLE IF NOT EXISTS applied_ops (
  op_id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL,
  op_type TEXT NOT NULL,
  device_id TEXT DEFAULT '',
  staff_id TEXT DEFAULT '',
  server_seq INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sync_dead_letters (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL,
  device_id TEXT DEFAULT '',
  op_id TEXT DEFAULT '',
  op_type TEXT DEFAULT '',
  payload TEXT NOT NULL,
  error_message TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_dead_letters_shop ON sync_dead_letters(shop_id, created_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  device_id TEXT DEFAULT '',
  action TEXT NOT NULL,
  detail TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_shop_created ON audit_logs(shop_id, created_at);

CREATE TABLE IF NOT EXISTS super_admins (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Extend existing tenant tables with shop_id, server_seq, and compact sales fields
ALTER TABLE batches ADD COLUMN shop_id TEXT NOT NULL DEFAULT 'shop-dhaka-care';
ALTER TABLE batches ADD COLUMN server_seq INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_batches_shop_seq ON batches(shop_id, server_seq);

ALTER TABLE customers ADD COLUMN shop_id TEXT NOT NULL DEFAULT 'shop-dhaka-care';
ALTER TABLE customers ADD COLUMN server_seq INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_customers_shop_seq ON customers(shop_id, server_seq);

ALTER TABLE suppliers ADD COLUMN shop_id TEXT NOT NULL DEFAULT 'shop-dhaka-care';
ALTER TABLE suppliers ADD COLUMN server_seq INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_suppliers_shop_seq ON suppliers(shop_id, server_seq);

ALTER TABLE staff ADD COLUMN shop_id TEXT NOT NULL DEFAULT 'shop-dhaka-care';
ALTER TABLE staff ADD COLUMN job_title TEXT DEFAULT 'Salesman';
ALTER TABLE staff ADD COLUMN can_give_discount INTEGER NOT NULL DEFAULT 1;
ALTER TABLE staff ADD COLUMN can_approve_cancel INTEGER NOT NULL DEFAULT 0;
ALTER TABLE staff ADD COLUMN server_seq INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_staff_shop_seq ON staff(shop_id, server_seq);

ALTER TABLE sales ADD COLUMN shop_id TEXT NOT NULL DEFAULT 'shop-dhaka-care';
ALTER TABLE sales ADD COLUMN op_id TEXT DEFAULT '';
ALTER TABLE sales ADD COLUMN device_id TEXT DEFAULT '';
ALTER TABLE sales ADD COLUMN status TEXT NOT NULL DEFAULT 'completed';
ALTER TABLE sales ADD COLUMN items_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE sales ADD COLUMN stock_discrepancy INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sales ADD COLUMN cancel_reason TEXT DEFAULT '';
ALTER TABLE sales ADD COLUMN cancel_requested_by TEXT DEFAULT '';
ALTER TABLE sales ADD COLUMN cancel_requested_at TEXT DEFAULT '';
ALTER TABLE sales ADD COLUMN cancel_reviewed_by TEXT DEFAULT '';
ALTER TABLE sales ADD COLUMN cancel_reviewed_at TEXT DEFAULT '';
ALTER TABLE sales ADD COLUMN cancel_review_note TEXT DEFAULT '';
ALTER TABLE sales ADD COLUMN server_seq INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_sales_shop_seq ON sales(shop_id, server_seq);

ALTER TABLE purchases ADD COLUMN shop_id TEXT NOT NULL DEFAULT 'shop-dhaka-care';
ALTER TABLE purchases ADD COLUMN op_id TEXT DEFAULT '';
ALTER TABLE purchases ADD COLUMN items_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE purchases ADD COLUMN server_seq INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_purchases_shop_seq ON purchases(shop_id, server_seq);

ALTER TABLE ledger_transactions ADD COLUMN shop_id TEXT NOT NULL DEFAULT 'shop-dhaka-care';
ALTER TABLE ledger_transactions ADD COLUMN op_id TEXT DEFAULT '';
ALTER TABLE ledger_transactions ADD COLUMN server_seq INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_ledger_shop_seq ON ledger_transactions(shop_id, server_seq);

ALTER TABLE expenses ADD COLUMN shop_id TEXT NOT NULL DEFAULT 'shop-dhaka-care';
ALTER TABLE expenses ADD COLUMN op_id TEXT DEFAULT '';
ALTER TABLE expenses ADD COLUMN expense_type TEXT NOT NULL DEFAULT 'expense';
ALTER TABLE expenses ADD COLUMN server_seq INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_expenses_shop_seq ON expenses(shop_id, server_seq);

ALTER TABLE settings ADD COLUMN shop_id TEXT NOT NULL DEFAULT 'shop-dhaka-care';
ALTER TABLE settings ADD COLUMN server_seq INTEGER NOT NULL DEFAULT 0;

-- Seed default shop & super-admin
INSERT OR IGNORE INTO shops (id, shop_code, name, name_bn, address, phone, dgda_license, plan, shop_features, billing_status, trial_ends_at)
VALUES (
  'shop-dhaka-care',
  'DHAKA-CARE',
  'Dhaka Care Pharmacy',
  'ঢাকা কেয়ার ফার্মেসি',
  'House 14, Road 2, Mirpur-10, Dhaka',
  '01711-223344',
  'DGDA-DHAKA-22941',
  'standard',
  '{"syncIntervalMin":60,"alertWindows":[30,60,90],"defaultUnit":"Strip"}',
  'active',
  '2027-12-31T23:59:59.000Z'
);

INSERT OR IGNORE INTO shop_seq (shop_id, current_seq) VALUES ('shop-dhaka-care', 0);

INSERT OR IGNORE INTO super_admins (id, username, password_hash)
VALUES ('sa-mehedi', 'mehedi-admin', 'mehedi-super-2026');
