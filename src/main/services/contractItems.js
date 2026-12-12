/**
 * services/contractItems.js — 合同清单项业务函数
 *
 * 业务规则（必须保持不变，见 CLAUDE.md）：
 * - is_supplement 三态：0 普通 / 1 合同外 / 2 增补
 * - sort_order 按 is_supplement 分组独立编号（普通 1..N，增补 1..M，合同外 1..K）
 * - 删除后同组 sort_order 递减重排
 * - 外转补（1 → 2）：sort_order 重算到增补组末尾
 *
 * 设计约定：渲染层持有完整清单（items），因此 sort_order 由渲染层算好后传入，
 * service 不再回头查库 —— 既省掉额外查询，也让本层 SQL 与改造前渲染层的 SQL
 * 完全一致，便于回归对照与既有测试断言。
 *
 * 合同金额重算由调用方显式调用 contracts.recalcAmount（与改造前一致）。
 *
 * ⚠️ transaction() 回调内必须用 runInTransaction（不是 run）。
 */

const { query, runInTransaction, transaction } = require('./db');
const { assertContractWritable } = require('./contractGuard');

const MARKER = { REGULAR: 0, OUTSIDE_CONTRACT: 1, SUPPLEMENT: 2 };
const VALID_MARKERS = [MARKER.REGULAR, MARKER.OUTSIDE_CONTRACT, MARKER.SUPPLEMENT];

/**
 * 数量 / 单价的合法性兜底。
 *
 * 负数会算出负总价与负合同金额，污染全部统计与报表；
 * 渲染层已有部分防御（输入框 Math.max(0,...)），但 service 是唯一持有写 SQL 的层，
 * 必须自己再拦一道（纵深防御）。
 */
function assertNonNegative(item) {
  if (!Number.isFinite(item.quantity) || item.quantity < 0) {
    throw new Error('数量不能为负数');
  }
  if (!Number.isFinite(item.unit_price) || item.unit_price < 0) {
    throw new Error('单价不能为负数');
  }
}

/**
 * 新增清单项。
 * @param {number} contractId
 * @param {object} item { category, name, spec, unit, quantity, unit_price, remark, is_supplement, sort_order }
 */
async function create(contractId, item) {
  await assertContractWritable(contractId);
  assertNonNegative(item);
  return transaction(async () => {
    const marker = item.is_supplement;
    const sortOrder = item.sort_order;
    const totalPrice = item.quantity * item.unit_price;

    const result = await runInTransaction(
      `INSERT INTO contract_items (contract_id, sort_order, category, name, spec, unit, quantity, unit_price, total_price, is_supplement, remark)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [contractId, sortOrder, item.category, item.name, item.spec, item.unit,
       item.quantity, item.unit_price, totalPrice, marker, item.remark]
    );
    return { id: result.lastInsertRowid, sortOrder };
  });
}

/**
 * 更新清单项。
 * 外转补（1 → 2）时传入新的 sort_order，本层负责落库。
 * @param {object} fields { category, name, spec, unit, quantity, unit_price, remark, is_supplement, sort_order? }
 */
async function update(id, contractId, fields) {
  await assertContractWritable(contractId);
  assertNonNegative(fields);
  return transaction(async () => {
    const totalPrice = fields.quantity * fields.unit_price;

    await runInTransaction(
      `UPDATE contract_items SET category=?, name=?, spec=?, unit=?, quantity=?, unit_price=?, total_price=?, remark=?, is_supplement=?
       WHERE id=?`,
      [fields.category, fields.name, fields.spec, fields.unit,
       fields.quantity, fields.unit_price, totalPrice, fields.remark, fields.is_supplement, id]
    );

    // 外转补：sort_order 排到现有增补项之后（仅当调用方给了新的 sort_order）
    if (fields.sort_order !== undefined && fields.sort_order !== null) {
      await runInTransaction(
        'UPDATE contract_items SET sort_order = ? WHERE id = ?',
        [fields.sort_order, id]
      );
    }

    return { changes: 1 };
  });
}

/**
 * 清单项被发货 / 安装明细引用时不允许删除。
 *
 * 为什么必须拦：shipment_items.item_id / installation_items.item_id 引用
 * contract_items 且**没有** ON DELETE CASCADE，所以：
 *   - FK 生效时（内存库 / 刚建库）→ DELETE 直接抛裸英文
 *     "FOREIGN KEY constraint failed"，用户看不懂；
 *   - FK 被 export 重置为 OFF 时（真实 App）→ 删除"成功"，却留下指向已删清单项的
 *     悬挂明细行，报表 JOIN 不出来，累计安装量 / 产值静默失真。
 * 口径与渲染层一致（有发货记录不能删除），这里补上「有安装记录」并把错误说清楚。
 */
function assertNotReferenced(ids) {
  for (const id of ids) {
    const shipped = countRows('SELECT COUNT(*) AS n FROM shipment_items WHERE item_id = ?', [id]);
    if (shipped > 0) throw new Error('该清单项已有发货记录，不能删除');
    const installed = countRows('SELECT COUNT(*) AS n FROM installation_items WHERE item_id = ?', [id]);
    if (installed > 0) throw new Error('该清单项已有安装记录，不能删除');
  }
}

/**
 * 取 COUNT(*) 的数值。
 *
 * 查不到行时按 0 处理（不抛异常）：本层是删除前的**补充闸门**，
 * 真正的引用完整性仍由 DB 外键兜底，闸门本身不应把删除流程搞崩。
 */
function countRows(sql, params) {
  const rows = query(sql, params);
  if (!Array.isArray(rows) || rows.length === 0) return 0;
  return Number(rows[0].n) || 0;
}

/**
 * 删除单个清单项，并重排同组 sort_order（消除空洞）。
 * @param {object} opts { is_supplement, sort_order } —— 渲染层已有该行信息
 */
async function remove(id, contractId, opts = {}) {
  await assertContractWritable(contractId);
  assertNotReferenced([id]);
  // 运单关联显式清理：真实 App 里 FK 级联不生效（见 services/express.js 注释）
  const { removeItemLinks } = require('./express');
  await removeItemLinks([id]);
  return transaction(async () => {
    await runInTransaction('DELETE FROM contract_items WHERE id = ?', [id]);
    if (opts.is_supplement !== undefined && opts.sort_order !== undefined) {
      await runInTransaction(
        'UPDATE contract_items SET sort_order = sort_order - 1 WHERE contract_id = ? AND is_supplement = ? AND sort_order > ?',
        [contractId, opts.is_supplement, opts.sort_order]
      );
    }
    return { changes: 1 };
  });
}

/**
 * 批量删除清单项，并对每个 is_supplement 分组重新分配 sort_order。
 */
async function bulkDelete(ids, contractId) {
  await assertContractWritable(contractId);
  if (ids.length === 0) return { changes: 0 };
  assertNotReferenced(ids);

  // 运单关联显式清理：真实 App 里 FK 级联不生效（见 services/express.js 注释）
  const { removeItemLinks } = require('./express');
  await removeItemLinks(ids);

  return transaction(async () => {
    const placeholders = ids.map(() => '?').join(',');
    const result = await runInTransaction(
      `DELETE FROM contract_items WHERE id IN (${placeholders})`,
      ids
    );

    for (const group of VALID_MARKERS) {
      const remaining = await query(
        'SELECT id FROM contract_items WHERE contract_id = ? AND is_supplement = ? ORDER BY sort_order, id',
        [contractId, group]
      );
      for (let i = 0; i < remaining.length; i++) {
        await runInTransaction('UPDATE contract_items SET sort_order = ? WHERE id = ?', [i + 1, remaining[i].id]);
      }
    }

    return { changes: result.changes };
  });
}

/**
 * 批量标记为增补（外转补），按传入顺序重排 sort_order。
 * @param {Array<number>} ids
 * @param {number} contractId
 * @param {number} startSortOrder 增补组内的起始 sort_order（渲染层计算）
 */
async function bulkMarkSupplement(ids, contractId, startSortOrder) {
  await assertContractWritable(contractId);
  if (ids.length === 0) return { changes: 0 };

  return transaction(async () => {
    let nextSortOrder = startSortOrder;
    for (const id of ids) {
      await runInTransaction(
        'UPDATE contract_items SET is_supplement = ?, sort_order = ? WHERE id = ?',
        [MARKER.SUPPLEMENT, nextSortOrder++, id]
      );
    }
    return { changes: ids.length };
  });
}

/**
 * 按给定顺序重排 sort_order（同一分组内）。
 */
async function reorder(ids, contractId) {
  await assertContractWritable(contractId);
  if (ids.length === 0) return { changes: 0 };

  return transaction(async () => {
    for (let i = 0; i < ids.length; i++) {
      await runInTransaction('UPDATE contract_items SET sort_order = ? WHERE id = ?',
        [i + 1, ids[i]]);
    }
    return { changes: ids.length };
  });
}

/**
 * 批量导入清单项（Excel 导入用）。
 * sort_order 由调用方按 is_supplement 分组算好后随 item 传入。
 */
async function bulkImport(contractId, items) {
  await assertContractWritable(contractId);
  if (items.length === 0) return { count: 0 };
  // 整批先校验：负数量 / 负单价会算出负总价，污染合同金额与全部统计报表。
  // 放在事务外，避免插了一半才失败（Excel 导入是整批语义）。
  for (const item of items) assertNonNegative(item);

  return transaction(async () => {
    for (const item of items) {
      await runInTransaction(
        `INSERT INTO contract_items (contract_id, sort_order, category, name, spec, unit, quantity, unit_price, total_price, is_supplement, remark)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [contractId, item.sort_order, item.category, item.name, item.spec, item.unit,
         item.quantity, item.unit_price, item.quantity * item.unit_price, item.is_supplement, item.remark]
      );
    }
    return { count: items.length };
  });
}

module.exports = {
  MARKER,
  VALID_MARKERS,
  create,
  update,
  remove,
  bulkDelete,
  bulkMarkSupplement,
  reorder,
  bulkImport,
};
