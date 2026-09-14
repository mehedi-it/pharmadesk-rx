-- PharmaDesk Rx by Mehedi IT Solution (mehediit.com | 01788326333)
-- Cloudflare D1 Initial Schema (0001_init.sql)

CREATE TABLE IF NOT EXISTS manufacturers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  short_name TEXT,
  sr_name TEXT,
  sr_phone TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS generics (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  indication TEXT,
  dosage_notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS medicines (
  id TEXT PRIMARY KEY,
  composite_key TEXT NOT NULL UNIQUE,
  brand_name TEXT NOT NULL,
  generic_id TEXT,
  generic_name TEXT NOT NULL,
  strength TEXT DEFAULT '',
  dosage_form TEXT NOT NULL DEFAULT 'Tablet',
  manufacturer_id TEXT,
  manufacturer_name TEXT NOT NULL,
  pack_size TEXT DEFAULT '10x10',
  pieces_per_strip INTEGER NOT NULL DEFAULT 10,
  strips_per_box INTEGER NOT NULL DEFAULT 10,
  mrp_per_strip REAL NOT NULL DEFAULT 0,
  mrp_per_piece REAL NOT NULL DEFAULT 0,
  tp_per_strip REAL NOT NULL DEFAULT 0,
  barcode TEXT DEFAULT '',
  rack_location TEXT DEFAULT '',
  reorder_level_strips INTEGER NOT NULL DEFAULT 5,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_medicines_brand ON medicines(brand_name);
CREATE INDEX IF NOT EXISTS idx_medicines_generic ON medicines(generic_name);
CREATE INDEX IF NOT EXISTS idx_medicines_barcode ON medicines(barcode);
CREATE INDEX IF NOT EXISTS idx_medicines_mfg ON medicines(manufacturer_name);

CREATE TABLE IF NOT EXISTS batches (
  id TEXT PRIMARY KEY,
  medicine_id TEXT NOT NULL,
  batch_no TEXT NOT NULL,
  expiry_date TEXT NOT NULL, -- YYYY-MM-DD (last day of expiry month)
  qty_strips REAL NOT NULL DEFAULT 0,
  tp_per_strip REAL NOT NULL DEFAULT 0,
  mrp_per_strip REAL NOT NULL DEFAULT 0,
  is_written_off INTEGER NOT NULL DEFAULT 0,
  write_off_reason TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_batches_med_exp ON batches(medicine_id, expiry_date);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  address TEXT DEFAULT '',
  total_credit REAL NOT NULL DEFAULT 0,
  total_repaid REAL NOT NULL DEFAULT 0,
  current_due REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  company TEXT NOT NULL,
  phone TEXT NOT NULL,
  total_billed REAL NOT NULL DEFAULT 0,
  total_paid REAL NOT NULL DEFAULT 0,
  current_due REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS staff (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('owner', 'salesperson')),
  pin TEXT NOT NULL,
  shift TEXT DEFAULT 'Morning Counter',
  can_edit_mrp INTEGER NOT NULL DEFAULT 0,
  can_view_profit INTEGER NOT NULL DEFAULT 0,
  can_delete_invoice INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sales (
  id TEXT PRIMARY KEY,
  invoice_no TEXT NOT NULL UNIQUE,
  customer_id TEXT,
  customer_name TEXT DEFAULT 'Walk-in Customer',
  customer_phone TEXT DEFAULT '',
  staff_id TEXT NOT NULL,
  staff_name TEXT NOT NULL,
  payment_mode TEXT NOT NULL CHECK(payment_mode IN ('Cash', 'bKash', 'Nagad', 'Rocket', 'Baki')),
  subtotal REAL NOT NULL DEFAULT 0,
  discount REAL NOT NULL DEFAULT 0,
  grand_total REAL NOT NULL DEFAULT 0,
  paid_amount REAL NOT NULL DEFAULT 0,
  due_amount REAL NOT NULL DEFAULT 0,
  total_cost REAL NOT NULL DEFAULT 0,
  profit REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sales_created ON sales(created_at);

CREATE TABLE IF NOT EXISTS sale_items (
  id TEXT PRIMARY KEY,
  sale_id TEXT NOT NULL,
  medicine_id TEXT NOT NULL,
  medicine_name TEXT NOT NULL,
  batch_id TEXT DEFAULT '',
  unit_type TEXT NOT NULL CHECK(unit_type IN ('Box', 'Strip', 'Piece')),
  qty REAL NOT NULL,
  strips_deducted REAL NOT NULL,
  unit_price REAL NOT NULL,
  subtotal REAL NOT NULL,
  cost_total REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS purchases (
  id TEXT PRIMARY KEY,
  invoice_no TEXT NOT NULL,
  supplier_id TEXT,
  supplier_name TEXT NOT NULL,
  purchase_date TEXT NOT NULL,
  payment_status TEXT NOT NULL,
  total_payable REAL NOT NULL DEFAULT 0,
  paid_amount REAL NOT NULL DEFAULT 0,
  due_amount REAL NOT NULL DEFAULT 0,
  staff_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS purchase_items (
  id TEXT PRIMARY KEY,
  purchase_id TEXT NOT NULL,
  medicine_id TEXT NOT NULL,
  medicine_name TEXT NOT NULL,
  batch_no TEXT NOT NULL,
  expiry_date TEXT NOT NULL,
  box_qty REAL NOT NULL DEFAULT 0,
  free_strips REAL NOT NULL DEFAULT 0,
  tp_per_box REAL NOT NULL DEFAULT 0,
  mrp_per_box REAL NOT NULL DEFAULT 0,
  total_tp REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS ledger_transactions (
  id TEXT PRIMARY KEY,
  party_type TEXT NOT NULL CHECK(party_type IN ('customer', 'supplier')),
  party_id TEXT NOT NULL,
  party_name TEXT NOT NULL,
  tx_type TEXT NOT NULL CHECK(tx_type IN ('credit', 'payment')),
  amount REAL NOT NULL,
  payment_mode TEXT DEFAULT 'Cash',
  reference_no TEXT DEFAULT '',
  note TEXT DEFAULT '',
  staff_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  note TEXT DEFAULT '',
  amount REAL NOT NULL,
  staff_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sync_queue (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('upsert', 'delete')),
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  synced_at TEXT
);
