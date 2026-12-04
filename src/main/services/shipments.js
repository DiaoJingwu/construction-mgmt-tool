/**
 * services/shipments.js — 发货记录业务函数
 *
 * 明细替换语义：编辑发货单时「删旧明细 + 插新明细」在同一个 transaction 内完成，
 * 消除了原来渲染层手工串多步时"删完明细、插到一半失败"的中间态。
 *
 * ⚠️ transaction() 回调内必须用 runInTransaction（不是 run）。
 */

const { query, runInTransaction, transaction } = require('./db');

/**
 * 新建发货单 + 明细。
 * @param {number} contractId
 * @param {object} header { recordDate, docNo, customerConfirmed, deliveryDate, serviceEntryDate }
 * @param {Array<{item_id:number, quantity:number}>} items
 */
async function create(contractId, header, items) {
  return transaction(async () => {
    const result = await runInTransaction(
      `INSERT INTO shipments (contract_id, record_date, doc_no, customer_confirmed, delivery_date, service_entry_date)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [contractId, header.recordDate, header.docNo || '', header.customerConfirmed ? 1 : 0,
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

/** 编辑发货单：更新主表 + 替换明细。 */
async function update(shipmentId, header, items) {
  return transaction(async () => {
    await runInTransaction(
      `UPDATE shipments SET record_date = ?, doc_no = ?, customer_confirmed = ?,
       delivery_date = ?, service_entry_date = ?,
       updated_at = datetime('now','localtime') WHERE id = ?`,
      [header.recordDate, header.docNo || '', header.customerConfirmed ? 1 : 0,
       header.deliveryDate || null, header.serviceEntryDate || null, shipmentId]
    );

    await runInTransaction('DELETE FROM shipment_items WHERE shipment_id = ?', [shipmentId]);
    for (const line of items) {
      await runInTransaction(
        'INSERT INTO shipment_items (shipment_id, item_id, quantity) VALUES (?, ?, ?)',
        [shipmentId, line.item_id, line.quantity]
      );
    }
    return { changes: 1 };
  });
}

/** 删除发货单（明细经 FK ON DELETE CASCADE 删除）。 */
async function remove(shipmentId) {
  return transaction(async () => {
    const result = await runInTransaction('DELETE FROM shipments WHERE id = ?', [shipmentId]);
    return { changes: result.changes };
  });
}

/**
 * 设置客户确认状态。
 * ⚠️ 0/1 以字面量内联，与重构前渲染层的 SQL 完全一致（既有断言按字面量匹配）。
 */
async function setConfirmed(shipmentId, confirmed) {
  return transaction(async () => {
    const result = await runInTransaction(
      `UPDATE shipments SET customer_confirmed = ${confirmed ? 1 : 0} WHERE id = ?`,
      [shipmentId]
    );
    return { changes: result.changes };
  });
}

/**
 * 批量导入发货记录（按日期分组）。
 * 校验：累计发货量不得超过合同量，超了整批拒绝并报明细。
 */
async function batchImport(contractId, imports) {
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
  setConfirmed,
  batchImport,
};
