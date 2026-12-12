/**
 * services/shipments.js — 发货记录业务函数
 *
 * 明细替换语义：编辑发货单时「删旧明细 + 插新明细」在同一个 transaction 内完成，
 * 消除了原来渲染层手工串多步时"删完明细、插到一半失败"的中间态。
 *
 * ⚠️ transaction() 回调内必须用 runInTransaction（不是 run）。
 */

const { query, runInTransaction, transaction } = require('./db');
const { assertContractWritable, assertEntityWritable } = require('./contractGuard');

/**
 * 发货明细的数量兜底：负数会拉低累计发货量与产值。
 *
 * ⚠️ 「累计发货量 > 合同量」的阻断式校验在**渲染层**做（ShipmentsTab.handleSave），
 *    因为它依赖跨表累计值；本层不重复实现，避免两处口径漂移。
 */
function assertNonNegativeQuantity(items) {
  for (const line of items) {
    if (!Number.isFinite(line.quantity) || line.quantity < 0) {
      throw new Error('发货数量不能为负数');
    }
  }
}

/**
 * 新建发货单 + 明细。
 *
 * ⚠️ customer_confirmed 恒为 0：确认状态只由验收上传单驱动
 *    （见 services/acceptanceUploads.js）。
 *
 * @param {number} contractId
 * @param {object} header { recordDate, remark, deliveryDate, serviceEntryDate }
 * @param {Array<{item_id:number, quantity:number}>} items
 */
async function create(contractId, header, items) {
  await assertContractWritable(contractId);
  assertNonNegativeQuantity(items);
  return transaction(async () => {
    const result = await runInTransaction(
      `INSERT INTO shipments (contract_id, record_date, remark, customer_confirmed, delivery_date, service_entry_date)
       VALUES (?, ?, ?, 0, ?, ?)`,
      [contractId, header.recordDate, header.remark || '',
       header.deliveryDate || null, header.serviceEntryDate || null]
    );
    const shipmentId = result.lastInsertRowid;

    for (const line of items) {
      await runInTransaction(
        'INSERT INTO shipment_items (shipment_id, item_id, quantity) VALUES (?, ?, ?)',
        [shipmentId, line.item_id, line.quantity]
      );
    }
    return { id: shipmentId };
  });
}

/**
 * 编辑发货单：更新主表 + 替换明细。
 *
 * ⚠️ **不写 customer_confirmed** —— 确认状态只由验收上传单驱动。
 *    早前这里写 header.customerConfirmed，勾选框下线后会把已确认记录重置为 0。
 */
async function update(shipmentId, header, items) {
  await assertEntityWritable('shipment', shipmentId);
  assertNonNegativeQuantity(items);
  return transaction(async () => {
    await runInTransaction(
      `UPDATE shipments SET record_date = ?, remark = ?,
       delivery_date = ?, service_entry_date = ?,
       updated_at = datetime('now','localtime') WHERE id = ?`,
      [header.recordDate, header.remark || '',
       header.deliveryDate || null, header.serviceEntryDate || null, shipmentId]
    );

    await runInTransaction('DELETE FROM shipment_items WHERE shipment_id = ?', [shipmentId]);
    for (const line of items) {
      await runInTransaction(
        'INSERT INTO shipment_items (shipment_id, item_id, quantity) VALUES (?, ?, ?)',
        [shipmentId, line.item_id, line.quantity]
      );
    }

    // 明细重建后清理运单关联：被移出本单的货物，对应运单关联行一并清掉
    // （运单关联挂在 contract_items 上，不会随 shipment_items 重建自动失效）。
    const { pruneItems } = require('./express');
    await pruneItems(shipmentId, items.map(l => l.item_id));

    return { changes: 1 };
  });
}

/**
 * 删除发货单（明细经 FK ON DELETE CASCADE 删除）。
 *
 * 顺带清掉验收上传单里指向它的关联行（多态引用没有 FK，需手工清理）。
 */
async function remove(shipmentId) {
  await assertEntityWritable('shipment', shipmentId);
  const { detachRecords } = require('./acceptanceUploads');
  await detachRecords('shipment', shipmentId);
  // 运单显式清理：真实 App 里 FK 级联不生效（见 services/express.js 注释）
  const { removeByShipment } = require('./express');
  await removeByShipment(shipmentId);
  return transaction(async () => {
    const result = await runInTransaction('DELETE FROM shipments WHERE id = ?', [shipmentId]);
    return { changes: result.changes };
  });
}

/**
 * 批量导入发货记录（按日期分组）。
 * 校验：累计发货量不得超过合同量，超了整批拒绝并报明细。
 */
async function batchImport(contractId, imports) {
  await assertContractWritable(contractId);
  return transaction(async () => {
    const shippedAcc = {};
    const contractQtyMap = {};
    const itemNameMap = {};
    const errors = [];

    for (const imp of imports) {
      for (const item of imp.items) {
        if (item.quantity <= 0) continue;
        if (!(item.item_id in shippedAcc)) {
          const [shipRow] = await query(
            `SELECT COALESCE(SUM(si.quantity), 0) as total FROM shipment_items si
             JOIN shipments s ON si.shipment_id = s.id
             WHERE s.contract_id = ? AND si.item_id = ?`,
            [contractId, item.item_id]
          );
          shippedAcc[item.item_id] = shipRow?.total || 0;
          const [ciRow] = await query(
            'SELECT name, quantity FROM contract_items WHERE id = ?', [item.item_id]
          );
          contractQtyMap[item.item_id] = ciRow?.quantity || 0;
          itemNameMap[item.item_id] = ciRow?.name || item.item_id;
        }
        shippedAcc[item.item_id] += item.quantity;
        if (shippedAcc[item.item_id] > contractQtyMap[item.item_id]) {
          errors.push(
            `${itemNameMap[item.item_id]}：累计 ${shippedAcc[item.item_id]} > 合同量 ${contractQtyMap[item.item_id]}`
          );
        }
      }
    }

    if (errors.length > 0) {
      throw new Error('以下设备发货量超出合同量：\n' + errors.join('\n'));
    }

    let count = 0;
    for (const imp of imports) {
      const validItems = imp.items.filter(i => i.quantity > 0);
      if (validItems.length === 0) continue;

      const shipResult = await runInTransaction(
        'INSERT INTO shipments (contract_id, record_date) VALUES (?, ?)',
        [contractId, imp.date]
      );
      const shipmentId = shipResult.lastInsertRowid;

      for (const item of validItems) {
        await runInTransaction(
          'INSERT INTO shipment_items (shipment_id, item_id, quantity) VALUES (?, ?, ?)',
          [shipmentId, item.item_id, item.quantity]
        );
      }
      count++;
    }
    return { count };
  });
}

module.exports = {
  create,
  update,
  remove,
  batchImport,
};
