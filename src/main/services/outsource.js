/**
 * services/outsource.js — 外协单业务函数
 *
 * ⚠️ 编辑外协单时**不碰 is_settled**（结算状态由 setSettled 单独切换）。
 * ⚠️ transaction() 回调内必须用 runInTransaction（不是 run）。
 */

const { query, runInTransaction, transaction } = require('./db');
const { assertContractWritable, assertEntityWritable } = require('./contractGuard');

/**
 * 新建外协单 + 明细。
 * @param {number} contractId
 * @param {object} header { outsourcer, orderDate, remark, totalAmount, installationId }
 * @param {Array<object>} items { category, name, spec, unit, quantity, unit_price, remark }
 */
async function create(contractId, header, items) {
  await assertContractWritable(contractId);
  return transaction(async () => {
    const result = await runInTransaction(
      'INSERT INTO outsource_orders (contract_id, outsourcer, order_date, remark, total_amount, installation_id) VALUES (?, ?, ?, ?, ?, ?)',
      [contractId, header.outsourcer, header.orderDate, header.remark || '',
       header.totalAmount, header.installationId || null]
    );
    const orderId = result.lastInsertRowid;

    for (const line of items) {
      const totalPrice = line.quantity * line.unit_price;
      await runInTransaction(
        'INSERT INTO outsource_items (order_id, category, name, spec, unit, quantity, unit_price, total_price, remark) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [orderId, line.category, line.name, line.spec || '', line.unit || '',
         line.quantity, line.unit_price, totalPrice, line.remark || '']
      );
    }
    return { id: orderId };
  });
}

/** 编辑外协单：更新主表（不碰 is_settled）+ 替换明细。 */
async function update(orderId, header, items) {
  await assertEntityWritable('outsource_order', orderId);
  return transaction(async () => {
    await runInTransaction(
      `UPDATE outsource_orders SET outsourcer = ?, order_date = ?, remark = ?, total_amount = ?,
       installation_id = ?, updated_at = datetime('now','localtime') WHERE id = ?`,
      [header.outsourcer, header.orderDate, header.remark || '',
       header.totalAmount, header.installationId || null, orderId]
    );

    await runInTransaction('DELETE FROM outsource_items WHERE order_id = ?', [orderId]);
    for (const line of items) {
      const totalPrice = line.quantity * line.unit_price;
      await runInTransaction(
        'INSERT INTO outsource_items (order_id, category, name, spec, unit, quantity, unit_price, total_price, remark) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [orderId, line.category, line.name, line.spec || '', line.unit || '',
         line.quantity, line.unit_price, totalPrice, line.remark || '']
      );
    }
    return { changes: 1 };
  });
}

/**
 * 删除外协单（明细经 FK ON DELETE CASCADE 删除）。
 *
 * 顺带清掉验收上传单里指向它的关联行（多态引用没有 FK，需手工清理）。
 */
async function remove(orderId) {
  await assertEntityWritable('outsource_order', orderId);
  const { detachRecords } = require('./acceptanceUploads');
  await detachRecords('outsource', orderId);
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
