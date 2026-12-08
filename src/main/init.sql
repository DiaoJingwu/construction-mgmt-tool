CREATE TABLE IF NOT EXISTS db_version (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS contracts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  contract_amount REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT '进行中',
  contract_no TEXT,
  client_name TEXT,
  signing_org TEXT,
  delivery_address TEXT,
  contact_person TEXT,
  our_rep TEXT,
  project_overview TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS contract_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  sort_order INTEGER,
  category TEXT,
  name TEXT NOT NULL,
  spec TEXT,
  unit TEXT,
  quantity REAL NOT NULL DEFAULT 0,
  unit_price REAL NOT NULL DEFAULT 0,
  total_price REAL NOT NULL DEFAULT 0,
  is_supplement INTEGER NOT NULL DEFAULT 0,
  remark TEXT
);

CREATE TABLE IF NOT EXISTS shipments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  record_date TEXT NOT NULL,
  doc_no TEXT,
  customer_confirmed INTEGER NOT NULL DEFAULT 0,
  remark TEXT,
  delivery_date TEXT,
  service_entry_date TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS shipment_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shipment_id INTEGER NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES contract_items(id),
  quantity REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS installations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  record_date TEXT NOT NULL,
  customer_confirmed INTEGER NOT NULL DEFAULT 0,
  remark TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS installation_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  installation_id INTEGER NOT NULL REFERENCES installations(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES contract_items(id),
  quantity REAL NOT NULL DEFAULT 0,
  remark TEXT
);

CREATE TABLE IF NOT EXISTS outsource_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  outsourcer TEXT NOT NULL,
  order_date TEXT NOT NULL,
  remark TEXT,
  total_amount REAL NOT NULL DEFAULT 0,
  is_settled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  installation_id INTEGER REFERENCES installations(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS outsource_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES outsource_orders(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  name TEXT NOT NULL,
  spec TEXT,
  unit TEXT,
  quantity REAL NOT NULL DEFAULT 0,
  unit_price REAL NOT NULL DEFAULT 0,
  total_price REAL NOT NULL DEFAULT 0,
  remark TEXT
);

CREATE TABLE IF NOT EXISTS attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_type TEXT NOT NULL,
  source_id INTEGER NOT NULL,
  file_type TEXT NOT NULL,
  file_path TEXT NOT NULL,
  original_name TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE INDEX IF NOT EXISTS idx_contract_items_contract ON contract_items(contract_id);
CREATE INDEX IF NOT EXISTS idx_shipments_contract ON shipments(contract_id);
CREATE INDEX IF NOT EXISTS idx_shipment_items_shipment ON shipment_items(shipment_id);
CREATE INDEX IF NOT EXISTS idx_shipment_items_item ON shipment_items(item_id);
CREATE INDEX IF NOT EXISTS idx_installations_contract ON installations(contract_id);
CREATE INDEX IF NOT EXISTS idx_installation_items_installation ON installation_items(installation_id);
CREATE INDEX IF NOT EXISTS idx_installation_items_item ON installation_items(item_id);
CREATE INDEX IF NOT EXISTS idx_outsource_orders_contract ON outsource_orders(contract_id);
CREATE INDEX IF NOT EXISTS idx_outsource_items_order ON outsource_items(order_id);
CREATE INDEX IF NOT EXISTS idx_attachments_source ON attachments(source_type, source_id);

CREATE TABLE IF NOT EXISTS credential_platforms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  url TEXT,
  remark TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS credential_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  platform_id INTEGER NOT NULL REFERENCES credential_platforms(id) ON DELETE CASCADE,
  account TEXT NOT NULL,
  password TEXT NOT NULL DEFAULT '',
  remark TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE INDEX IF NOT EXISTS idx_credential_platforms_contract ON credential_platforms(contract_id);
CREATE INDEX IF NOT EXISTS idx_credential_accounts_platform ON credential_accounts(platform_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_credential_account_uniq ON credential_accounts(platform_id, account);

-- 验收上传单：一张单 = 一次上传动作 = 一次多记录关联
CREATE TABLE IF NOT EXISTS acceptance_uploads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL,
  upload_date TEXT NOT NULL,
  remark TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS acceptance_upload_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  upload_id INTEGER NOT NULL REFERENCES acceptance_uploads(id) ON DELETE CASCADE,
  source_id INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_acc_items_upload ON acceptance_upload_items(upload_id);
CREATE INDEX IF NOT EXISTS idx_acc_items_source ON acceptance_upload_items(source_id);
