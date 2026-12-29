/**
 * services/outsource.js — 外协单业务函数
 *
 * ⚠️ 编辑外协单时**不碰 is_settled**（结算状态由 setSettled 单独切换）。
 * ⚠️ transaction() 回调内必须用 runInTransaction（不是 run）。
 *
 * 关联记录（v15 改造）：
 *   外协单可关联**多条**安装记录，关联行落在 outsource_record_links；
 *   outsource_orders.installation_id 继续写**第一条**关联记录（历史口径兼容：
 *   列表「关联安装」列与旧数据仍按单值读）。
 */

const { query, runInTransaction, transaction } = require('./db');
const { assertContractWritable, assertEntityWritable } = require('./contractGuard');
const outsourceLinks = require('./outsourceLinks');

/**
 * 外协明细的数量 / 单价兜底：负数会算出负金额，污染外协成本统计。
 */
function assertNonNegativeAmounts(items) {
  for (const line of items) {
    if (!Number.isFinite(line.quantity) || line.quantity < 0) {
      throw new Error('数量不能为负数');
    }
    if (!Number.isFinite(line.unit_price) || line.unit_price < 0) {
      throw new Error('单价不能为负数');
    }
    // 「只有金额」的行：amount 为负同样会污染外协成本统计
    if (line.amount !== undefined && line.amount !== null
        && (!Number.isFinite(line.amount) || line.amount < 0)) {
      throw new Error('金额不能为负数');
    }
  }
}

/**
 * 新建外协单 + 明细。
 * @param {number} contractId
 * @param {object} header { outsourcer, orderDate, remark, totalAmount, installationId, linkedRecordIds,
 *                          unitId, unitContact, unitPhone }  // v17：unit_id + 名称/联系人/电话四列快照（名称快照 = outsourcer）
 * @param {Array<object>} items { category, name, spec, unit, quantity, unit_price, remark }
 */
async function create(contractId, header, items) {
  await assertContractWritable(contractId);
  assertNonNegativeAmounts(items);
  const linkedIds = outsourceLinks.normalizeLinkIds(header.linkedRecordIds);
  // installation_id 继续写第一条关联记录（历史口径兼容）
  const primaryInstallationId = linkedIds.length ? linkedIds[0] : (header.installationId || null);

  const orderId = await transaction(async () => {
    const result = await runInTransaction(
      `INSERT INTO outsource_orders (contract_id, outsourcer, order_date, remark, total_amount, installation_id,
         unit_id, unit_contact, unit_phone) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [contractId, header.outsourcer, header.orderDate, header.remark || '',
       header.totalAmount, primaryInstallationId,
       // v17 单位引用：unit_id + 名称/联系人/电话快照（名称快照 = outsourcer 列，下游读取不变）
       header.unitId || null, header.unitContact || '', header.unitPhone || '']
    );
    const newId = result.lastInsertRowid;

    for (const line of items) {
      // 数量 > 0 → 数量×单价（既有口径）；数量为 0 的「只有金额」行 → 用显式 amount
      const totalPrice = Number(line.quantity) > 0
        ? line.quantity * line.unit_price
        : (Number(line.amount) || 0);
      await runInTransaction(
        'INSERT INTO outsource_items (order_id, category, name, spec, unit, quantity, unit_price, total_price, remark) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [newId, line.category, line.name, line.spec || '', line.unit || '',
         line.quantity, line.unit_price, totalPrice, line.remark || '']
      );
    }

    await outsourceLinks.replaceLinksInTx(newId, contractId, 'installation', linkedIds);
    return newId;
  });

  // 关联记录的图片自动复制过来（放在事务外：涉及文件 IO）
  const sync = await outsourceLinks.syncImages(orderId);
  return { id: orderId, imageSync: sync };
}

/** 编辑外协单：更新主表（不碰 is_settled）+ 替换明细。 */
async function update(orderId, header, items) {
  await assertEntityWritable('outsource_order', orderId);
  assertNonNegativeAmounts(items);
  const linkedIds = outsourceLinks.normalizeLinkIds(header.linkedRecordIds);
  const primaryInstallationId = linkedIds.length ? linkedIds[0] : (header.installationId || null);

  const rows = await query('SELECT contract_id FROM outsource_orders WHERE id = ?', [orderId]);
  const contractId = rows[0]?.contract_id;

  // ⚠️ 关联行必须写在同一个事务里：runInTransaction 不落盘，
  //    只有 transaction() 提交后才会 saveDb()。
  await transaction(async () => {
    await runInTransaction(
      `UPDATE outsource_orders SET outsourcer = ?, order_date = ?, remark = ?, total_amount = ?,
       installation_id = ?, unit_id = ?, unit_contact = ?, unit_phone = ?,
       updated_at = datetime('now','localtime') WHERE id = ?`,
      [header.outsourcer, header.orderDate, header.remark || '',
       header.totalAmount, primaryInstallationId,
       header.unitId || null, header.unitContact || '', header.unitPhone || '', orderId]
    );

    await runInTransaction('DELETE FROM outsource_items WHERE order_id = ?', [orderId]);
    for (const line of items) {
      // 数量 > 0 → 数量×单价（既有口径）；数量为 0 的「只有金额」行 → 用显式 amount
      const totalPrice = Number(line.quantity) > 0
        ? line.quantity * line.unit_price
        : (Number(line.amount) || 0);
      await runInTransaction(
        'INSERT INTO outsource_items (order_id, category, name, spec, unit, quantity, unit_price, total_price, remark) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [orderId, line.category, line.name, line.spec || '', line.unit || '',
         line.quantity, line.unit_price, totalPrice, line.remark || '']
      );
    }

    await outsourceLinks.replaceLinksInTx(orderId, contractId, 'installation', linkedIds);
  });

  const sync = await outsourceLinks.syncImages(orderId);
  return { changes: 1, imageSync: sync };
}

/**
 * 删除外协单（明细经 FK ON DELETE CASCADE 删除）。
 *
 * 顺带清掉验收上传单里指向它的关联行（多态引用没有 FK，需手工清理），
 * 以及 outsource_record_links 关联行（sql.js 下级联不生效，必须显式删）。
 */
async function remove(orderId) {
  await assertEntityWritable('outsource_order', orderId);
  const { detachRecords } = require('./acceptanceUploads');
  await detachRecords('outsource', orderId);
  await outsourceLinks.deleteByOrder(orderId);
  return transaction(async () => {
    const result = await runInTransaction('DELETE FROM outsource_orders WHERE id = ?', [orderId]);
    return { changes: result.changes };
  });
}

module.exports = {
  create,
  update,
  remove,
};
