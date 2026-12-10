/**
 * express-schema.js — 发货运单表的 schema 对账
 *
 * 为什么需要：`CREATE TABLE IF NOT EXISTS` 在「表已存在、但列结构不同」时会**静默跳过**。
 * 早期版本曾用过 `tracking_no` 的旧结构表，只靠 IF NOT EXISTS 升级的话，
 * 会留下一张缺列的表，直到运行时才炸「no such column: express_no」。
 *
 * 这里显式比对列：结构不符就重建，并尽量把旧数据搬过去（运单号沿用旧列）。
 *
 * 用工厂函数而非直接 require：本模块需要 database.js 内部的 `db` 句柄与 `query()`，
 * 而 database.js 又要 require 本模块 —— 相互 require 会形成循环依赖（拿到 undefined）。
 * 这里由 database.js 主动注入依赖，依赖方向单一。
 */

/** 目标结构的列（缺一列即视为结构不符）。 */
const EXPRESS_COLUMNS = [
  'id', 'contract_id', 'shipment_id', 'express_no', 'carrier', 'remark', 'created_at', 'updated_at',
];
const EXPRESS_ITEMS_COLUMNS = ['id', 'express_id', 'item_id', 'quantity'];

/** 建表 DDL（与 init.sql 保持一致）。 */
const EXPRESS_DDL = `CREATE TABLE IF NOT EXISTS shipment_express (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contract_id INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  shipment_id INTEGER NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
  express_no TEXT NOT NULL,
  carrier TEXT,
  remark TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
)`;

const EXPRESS_ITEMS_DDL = `CREATE TABLE IF NOT EXISTS shipment_express_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  express_id INTEGER NOT NULL REFERENCES shipment_express(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES contract_items(id) ON DELETE CASCADE,
  quantity REAL NOT NULL DEFAULT 0,
  UNIQUE(express_id, item_id)
)`;

function createEnsureExpressSchema({ getDb, query, run }) {
  // db 句柄在 initInMemory / initDatabase 里会被重新赋值，故惰性获取
  const db = () => getDb();

  /** 表是否存在。 */
  function tableExists(name) {
    return query("SELECT name FROM sqlite_master WHERE type='table' AND name = ?", [name]).length > 0;
  }

  /** 表的列名列表（表不存在 → 空数组）。 */
  function tableColumns(name) {
    if (!tableExists(name)) return [];
    return query(`PRAGMA table_info(${name})`).map(r => r.name);
  }

  /**
   * 对账：缺表则建，结构不符则重建并搬数据。幂等。
   * @returns {{action:string}}
   */
  return function ensureExpressSchema() {
    const mainCols = tableColumns('shipment_express');
    const itemCols = tableColumns('shipment_express_items');
    const mainOk = EXPRESS_COLUMNS.every(c => mainCols.includes(c));
    const itemsOk = EXPRESS_ITEMS_COLUMNS.every(c => itemCols.includes(c));

    // 两张表都不存在 → 直接建（全新库）
    if (mainCols.length === 0 && itemCols.length === 0) {
      db().run(EXPRESS_DDL);
      db().run(EXPRESS_ITEMS_DDL);
      db().run('CREATE UNIQUE INDEX IF NOT EXISTS idx_shipment_express_uniq ON shipment_express(shipment_id, express_no)');
      db().run('CREATE INDEX IF NOT EXISTS idx_shipment_express_contract ON shipment_express(contract_id)');
      db().run('CREATE INDEX IF NOT EXISTS idx_shipment_express_items_item ON shipment_express_items(item_id)');
      return { action: 'created' };
    }

    if (mainOk && itemsOk) return { action: 'ok' };

    // 结构不符 → 重建。重建期间关掉外键，
    // 避免 ALTER TABLE RENAME 改写其他表里指向旧表名的 FK 定义。
    db().run('PRAGMA foreign_keys = OFF');
    try {
      db().run('DROP INDEX IF EXISTS idx_shipment_express_uniq');
      db().run('DROP INDEX IF EXISTS idx_shipment_express_contract');
      db().run('DROP INDEX IF EXISTS idx_shipment_express_items_item');

      // 旧运单 id → 新运单 id 的映射，供关联表搬运用
      const idMap = {};

      if (!mainOk && mainCols.length > 0) {
        const oldRows = query('SELECT * FROM shipment_express');
        db().run('DROP TABLE shipment_express');
        db().run(EXPRESS_DDL);
        for (const row of oldRows) {
          const no = row.express_no || row.tracking_no;
          if (!no) continue;
          const ship = query('SELECT contract_id FROM shipments WHERE id = ?', [row.shipment_id])[0];
          if (!ship) continue; // 发货单已不存在 → 丢弃这条孤儿运单
          const now = new Date().toISOString();
          const ins = run(
            `INSERT INTO shipment_express (contract_id, shipment_id, express_no, carrier, remark, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [ship.contract_id, row.shipment_id, String(no),
             row.carrier == null ? '' : row.carrier,
             row.remark == null ? '' : row.remark,
             row.created_at || now, row.updated_at || now]
          );
          idMap[row.id] = ins.lastInsertRowid;
        }
      } else {
        db().run(EXPRESS_DDL);
      }

      if (!itemsOk && itemCols.length > 0) {
        const oldItems = query('SELECT * FROM shipment_express_items');
        db().run('DROP TABLE shipment_express_items');
        db().run(EXPRESS_ITEMS_DDL);
        for (const row of oldItems) {
          const newExpressId = idMap[row.express_id] !== undefined ? idMap[row.express_id] : row.express_id;
          if (!query('SELECT id FROM shipment_express WHERE id = ?', [newExpressId])[0]) continue; // 孤儿关联丢弃
          if (!query('SELECT id FROM contract_items WHERE id = ?', [row.item_id])[0]) continue;
          run(
            'INSERT INTO shipment_express_items (express_id, item_id, quantity) VALUES (?, ?, ?)',
            [newExpressId, row.item_id, row.quantity == null ? 0 : row.quantity]
          );
        }
      } else {
        db().run(EXPRESS_ITEMS_DDL);
      }

      db().run('CREATE UNIQUE INDEX IF NOT EXISTS idx_shipment_express_uniq ON shipment_express(shipment_id, express_no)');
      db().run('CREATE INDEX IF NOT EXISTS idx_shipment_express_contract ON shipment_express(contract_id)');
      db().run('CREATE INDEX IF NOT EXISTS idx_shipment_express_items_item ON shipment_express_items(item_id)');
    } finally {
      db().run('PRAGMA foreign_keys = ON');
    }

    return { action: 'rebuilt' };
  };
}

module.exports = { createEnsureExpressSchema, EXPRESS_COLUMNS, EXPRESS_ITEMS_COLUMNS };