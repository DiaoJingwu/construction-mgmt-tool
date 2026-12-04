/**
 * services/installations.js — 安装记录业务函数
 *
 * ⚠️ 业务规则（CLAUDE.md 的设计选择，不是 bug）：
 *    安装量 > 已发货量 时，渲染层显示红字「超出!」但**不阻止保存**。
 *    本 service 也不做阻断校验（batchImport 除外，那条链路原本就有硬校验）。
 *
 * ⚠️ transaction() 回调内必须用 runInTransaction（不是 run）。
 */

const { query, runInTransaction, transaction } = require('./db');

/**
 * 新建安装单 + 明细。
 * @param {number} contractId
 * @param {object} header { recordDate, customerConfirmed, remark }
 * @param {Array<{item_id:number, quantity:number, position?:string}>} items
 */
async function create(contractId, header, items) {
  return transaction(async () => {
    const result = await runInTransaction(
      'INSERT INTO installations (contract_id, record_date, customer_confirmed, remark) VALUES (?, ?, ?, ?)',
      [contractId, header.recordDate, header.customerConfirmed ? 1 : 0, header.remark || '']
    );
    const recordId = result.lastInsertRowid;

    for (const line of items) {
      await runInTransaction(
        'INSERT INTO installation_items (installation_id, item_id, quantity, remark) VALUES (?, ?, ?, ?)',
        [recordId, line.item_id, line.quantity, line.position || '']
      );
    }
    return { id: recordId };
  });
}

/** 编辑安装单：更新主表 + 替换明细。 */
async function update(recordId, header, items) {
  return transaction(async () => {
    await runInTransaction(
      `UPDATE installations SET record_date = ?, customer_confirmed = ?, remark = ?,
       updated_at = datetime('now','localtime') WHERE id = ?`,
      [header.recordDate, header.customerConfirmed ? 1 : 0, header.remark || '', recordId]
    );

    await runInTransaction('DELETE FROM installation_items WHERE installation_id = ?', [recordId]);
    for (const line of items) {
      await runInTransaction(
        'INSERT INTO installation_items (installation_id, item_id, quantity, remark) VALUES (?, ?, ?, ?)',
        [recordId, line.item_id, line.quantity, line.position || '']
      );
    }
    return { changes: 1 };
  });
}

/** 删除安装单（明细经 FK ON DELETE CASCADE 删除）。 */
async function remove(recordId) {
  return transaction(async () => {
    const result = await runInTransaction('DELETE FROM installations WHERE id = ?', [recordId]);
    return { changes: result.changes };
  });
}

/**
 * 设置客户确认状态。
 * ⚠️ 0/1 以字面量内联，与重构前渲染层的 SQL 完全一致（既有断言按字面量匹配）。
 */
async function setConfirmed(recordId, confirmed) {
  return transaction(async () => {
    const result = await runInTransaction(
      `UPDATE installations SET customer_confirmed = ${confirmed ? 1 : 0} WHERE id = ?`,
      [recordId]
    );
    return { changes: result.changes };
  });
}

/**
 * 批量导入安装记录（按日期分组）。
 * 校验：累计安装量不得超过已发货量，超了整批拒绝并报明细。
 * （这条链路是硬校验，与单条新增/编辑的"仅提示不阻断"不同。）
 */
async function batchImport(contractId, imports) {
  return transaction(async () => {
    const installedAcc = {};
    const shippedTotalMap = {};
    const itemNameMap = {};
    const errors = [];

    for (const imp of imports) {
      for (const item of imp.items) {
        if (item.quantity <= 0) continue;
        if (!(item.item_id in installedAcc)) {
          const [shipRow] = await query(
            `SELECT COALESCE(SUM(si.quantity), 0) as total FROM shipment_items si
             JOIN shipments s ON si.shipment_id = s.id
             WHERE s.contract_id = ? AND si.item_id = ?`,
            [contractId, item.item_id]
          );
          shippedTotalMap[item.item_id] = shipRow?.total || 0;
          const [instRow] = await query(
            `SELECT COALESCE(SUM(ii.quantity), 0) as total FROM installation_items ii
             JOIN installations i ON ii.installation_id = i.id
             WHERE i.contract_id = ? AND ii.item_id = ?`,
            [contractId, item.item_id]
          );
          installedAcc[item.item_id] = instRow?.total || 0;
          const [ciRow] = await query(
            'SELECT name FROM contract_items WHERE id = ?', [item.item_id]
          );
          itemNameMap[item.item_id] = ciRow?.name || item.item_id;
        }
        installedAcc[item.item_id] += item.quantity;
        if (installedAcc[item.item_id] > shippedTotalMap[item.item_id]) {
          errors.push(
            `${itemNameMap[item.item_id]}：累计安装 ${installedAcc[item.item_id]} > 已发货 ${shippedTotalMap[item.item_id]}`
          );
        }
      }
    }

    if (errors.length > 0) {
      throw new Error('以下设备安装量超出已发货量：\n' + errors.join('\n'));
    }

    let count = 0;
    for (const imp of imports) {
      const validItems = imp.items.filter(i => i.quantity > 0);
      if (validItems.length === 0) continue;

      const instResult = await runInTransaction(
        'INSERT INTO installations (contract_id, record_date) VALUES (?, ?)',
        [contractId, imp.date]
      );
      const installationId = instResult.lastInsertRowid;

      for (const item of validItems) {
        await runInTransaction(
          'INSERT INTO installation_items (installation_id, item_id, quantity) VALUES (?, ?, ?)',
          [installationId, item.item_id, item.quantity]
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
