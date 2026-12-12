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
const { assertContractWritable, assertEntityWritable } = require('./contractGuard');

/**
 * 安装明细的数量兜底：负数会拉低累计安装量与产值。
 *
 * ⚠️ 「安装量 > 已发货量」按既定设计**不阻断**（见文件头注释），
 *    这里只拦负数与 0 以外的非法值，不改业务口径。
 */
function assertNonNegativeQuantity(items) {
  for (const line of items) {
    if (!Number.isFinite(line.quantity) || line.quantity < 0) {
      throw new Error('安装数量不能为负数');
    }
  }
}

/**
 * 新建安装单 + 明细。
 *
 * ⚠️ customer_confirmed 恒为 0：确认状态只由验收上传单驱动
 *    （见 services/acceptanceUploads.js）。
 *
 * @param {number} contractId
 * @param {object} header { recordDate, remark }
 * @param {Array<{item_id:number, quantity:number, position?:string}>} items
 */
async function create(contractId, header, items) {
  await assertContractWritable(contractId);
  assertNonNegativeQuantity(items);
  return transaction(async () => {
    const result = await runInTransaction(
      'INSERT INTO installations (contract_id, record_date, customer_confirmed, remark) VALUES (?, ?, 0, ?)',
      [contractId, header.recordDate, header.remark || '']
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

/**
 * 编辑安装单：更新主表 + 替换明细。
 *
 * ⚠️ **不写 customer_confirmed** —— 确认状态只由验收上传单驱动。
 */
async function update(recordId, header, items) {
  await assertEntityWritable('installation', recordId);
  assertNonNegativeQuantity(items);
  return transaction(async () => {
    await runInTransaction(
      `UPDATE installations SET record_date = ?, remark = ?,
       updated_at = datetime('now','localtime') WHERE id = ?`,
      [header.recordDate, header.remark || '', recordId]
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

/**
 * 删除安装单（明细经 FK ON DELETE CASCADE 删除）。
 *
 * 顺带清掉验收上传单里指向它的关联行（多态引用没有 FK，需手工清理）。
 */
async function remove(recordId) {
  await assertEntityWritable('installation', recordId);
  const { detachRecords } = require('./acceptanceUploads');
  await detachRecords('installation', recordId);
  return transaction(async () => {
    const result = await runInTransaction('DELETE FROM installations WHERE id = ?', [recordId]);
    return { changes: result.changes };
  });
}

/**
 * 批量导入安装记录（按日期分组）。
 * 校验：累计安装量不得超过已发货量，超了整批拒绝并报明细。
 * （这条链路是硬校验，与单条新增/编辑的"仅提示不阻断"不同。）
 */
async function batchImport(contractId, imports) {
  await assertContractWritable(contractId);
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
  batchImport,
};
