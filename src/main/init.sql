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
  contact_phone TEXT,
  client_rep TEXT,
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
  -- 外协单位名称快照（v17 前为自由文本；之后由单位库 picker 选择写入，下游统计 / 导出继续读这一列）
  outsourcer TEXT NOT NULL,
  order_date TEXT NOT NULL,
  remark TEXT,
  total_amount REAL NOT NULL DEFAULT 0,
  is_settled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  installation_id INTEGER REFERENCES installations(id) ON DELETE SET NULL,
  -- v17 外协单位引用：unit_id 指向 outsource_units（NULL = 历史自由文本单），
  -- 名称快照沿用 outsourcer 列，联系人 / 电话随单快照（单位库改动不回写历史单）
  unit_id INTEGER,
  unit_contact TEXT NOT NULL DEFAULT '',
  unit_phone TEXT NOT NULL DEFAULT ''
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
  construction_amount REAL NOT NULL DEFAULT 0,
  purchase_amount REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS acceptance_upload_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  upload_id INTEGER NOT NULL REFERENCES acceptance_uploads(id) ON DELETE CASCADE,
  source_id INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_acc_items_upload ON acceptance_upload_items(upload_id);
CREATE INDEX IF NOT EXISTS idx_acc_items_source ON acceptance_upload_items(source_id);

-- 发货运单：快递单号（一个单号可对应多条货物明细）
CREATE TABLE IF NOT EXISTS shipment_express (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  shipment_id INTEGER NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  express_no TEXT NOT NULL,
  carrier TEXT,
  remark TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
-- 同一发货单内单号唯一（重复录入走合并，见 services/express.js）
CREATE UNIQUE INDEX IF NOT EXISTS idx_shipment_express_uniq ON shipment_express(shipment_id, express_no);
CREATE INDEX IF NOT EXISTS idx_shipment_express_contract ON shipment_express(contract_id);

-- 运单 ↔ 货物明细行（多对多）
-- ⚠️ item_id 指向 contract_items（清单项）而非 shipment_items：
--    编辑发货单会删旧建新地重建 shipment_items 行，其 id 每次都变，
--    指向它会让运单关联在用户改一次发货单后全部悬空。
CREATE TABLE IF NOT EXISTS shipment_express_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  express_id INTEGER NOT NULL REFERENCES shipment_express(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES contract_items(id) ON DELETE CASCADE,
  quantity REAL NOT NULL DEFAULT 0,
  UNIQUE(express_id, item_id)
);
CREATE INDEX IF NOT EXISTS idx_shipment_express_items_item ON shipment_express_items(item_id);

-- 项目文件管理：按项目上传的文件（记录留「文件名称 + 文件大小 + 日期」，文件本体在 data/files）
CREATE TABLE IF NOT EXISTS project_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  file_type TEXT NOT NULL,
  -- 备注列已从界面下线（v13 建的列保留不动，历史值不再展示）
  remark TEXT NOT NULL DEFAULT '',
  -- 文件大小（字节）：导入时落库；存量行为 NULL，界面显示「—」
  file_size INTEGER,
  -- 收藏标记（0/1）：文件级星标，模块内「只看收藏」筛选用
  is_favorite INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE INDEX IF NOT EXISTS idx_project_files_contract ON project_files(contract_id);

-- 外协单 ↔ 关联记录（一条外协单可关联多条安装记录；图片按关联自动复制过来）
CREATE TABLE IF NOT EXISTS outsource_record_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES outsource_orders(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL DEFAULT 'installation',
  source_id INTEGER NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_outsource_record_links_uniq ON outsource_record_links(order_id, source_type, source_id);
-- 同一条记录不能被两个外协单占用（沿用「一条安装记录只对应一个外协单」的旧口径）
CREATE UNIQUE INDEX IF NOT EXISTS idx_outsource_record_links_source ON outsource_record_links(source_type, source_id);
CREATE INDEX IF NOT EXISTS idx_outsource_record_links_order ON outsource_record_links(order_id);

-- 外协单位库（v17）：全 app 共享，**不挂 contract_id**（全库第一个全局业务表）
-- 记录引用方式 = unit_id + 名称/联系人/电话 四列快照；停用 = is_active 0（新记录不可选，历史单据不受影响）
CREATE TABLE IF NOT EXISTS outsource_units (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  contact TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
-- 单位名称全局唯一（历史去重导入与新增查重都靠这条唯一索引兜底）
CREATE UNIQUE INDEX IF NOT EXISTS idx_outsource_units_name ON outsource_units(name);
