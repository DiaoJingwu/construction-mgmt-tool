/**
 * services/express.js — 发货运单（快递单号）业务函数
 *
 * 业务规则：
 *  - 一个运单（快递单号）可对应多条货物明细；一条明细也可拆到多个运单（多对多）。
 *  - 同一发货单内重复录入同一单号 → **合并**（不新增行），把勾选的货物并入已有运单。
 *  - 运单数量只是把既有发货量再切分：单行数量不得超过该行本次发货量，
 *    同一货物在所有运单上的数量之和也不得超过该行本次发货量。
 *  - 归档项目一律只读（见 contractGuard）。
 *
 * ⚠️ 关联表 shipment_express_items.item_id 指向 **contract_items**（清单项）
 *    而非 shipment_items：编辑发货单会删旧建新地重建 shipment_items 行、id 每次都变，
 *    指向它会让运单关联在用户改一次发货单后全部悬空。
 *
 * ⚠️ transaction() 回调内必须用 runInTransaction（不是 run）。
 */

const { query, runInTransaction, transaction } = require('./db');
const { assertContractWritable, assertEntityWritable } = require('./contractGuard');

/** 快递100聚合查询入口：服务端按单号特征自动识别快递公司并跳转，单号自动带入。 */
const TRACKING_BASE_URL = 'https://www.kuaidi100.com/chaxun';

/** 取第一行，没有则 null。 */
function first(rows) {
  return rows && rows.length ? rows[0] : null;
}

/**
 * 校验运单明细：
 *  - 每行数量不得超过该行本次发货量；
 *  - 同一货物在所有运单上的数量之和不得超过该行本次发货量；
 *  - 货物必须确实在本次发货明细里。
 *
 * @param {number} shipmentId
 * @param {Array<{item_id:number, quantity:number}>} entries
 * @param {number|null} excludeExpressId 统计其他运单占用时排除自身（编辑/合并时用）
 */
async function validateEntries(shipmentId, entries, excludeExpressId) {
  const shippedRows = await query(
    `SELECT si.item_id, si.quantity, ci.name
     FROM shipment_items si
     JOIN contract_items ci ON ci.id = si.item_id
     WHERE si.shipment_id = ?`,
    [shipmentId]
  );
  const shipped = new Map();
  for (const row of shippedRows) shipped.set(row.item_id, row);

  const errors = [];

  // 数量必须为正：0 / 负数是脏数据（占了位却没数量，或直接拉低运单数量汇总）。
  // IPC 层已有同样的校验，这里是 service 层的纵深防御（与其它业务域口径一致）。
  for (const e of entries) {
    if (!Number.isFinite(e.quantity) || e.quantity <= 0) {
      throw new Error('运单关联数量必须大于 0');
    }
  }

  // 同一批内先按 item 汇总（同一货物被勾选多次时也要累加）
  const mine = new Map();
  for (const e of entries) {
    mine.set(e.item_id, (mine.get(e.item_id) || 0) + e.quantity);
  }

  for (const [itemId, qty] of mine) {
    const row = shipped.get(itemId);
    if (!row) {
      errors.push(`该货物不在本次发货明细中（item_id=${itemId}）`);
      continue;
    }
    if (qty > row.quantity) {
      errors.push(`${row.name}：本单号数量 ${qty} 超过本次发货量 ${row.quantity}`);
    }

    const others = await query(
      `SELECT COALESCE(SUM(sei.quantity), 0) AS total
       FROM shipment_express_items sei
       JOIN shipment_express e ON e.id = sei.express_id
       WHERE e.shipment_id = ? AND sei.item_id = ? AND sei.express_id != ?`,
      [shipmentId, itemId, excludeExpressId === null || excludeExpressId === undefined ? -1 : excludeExpressId]
    );
    const otherTotal = others[0]?.total || 0;
    if (otherTotal + qty > row.quantity) {
      errors.push(
        `${row.name}：所有运单数量合计 ${otherTotal + qty} 超过本次发货量 ${row.quantity}`
      );
    }
  }

  if (errors.length > 0) {
    throw new Error('运单数量校验未通过：\n' + errors.join('\n'));
  }
}

/**
 * 新建运单。同一发货单内单号已存在 → 合并（把勾选的货物并入已有运单）。
 *
 * @param {number} contractId
 * @param {number} shipmentId
 * @param {string} expressNo
 * @param {string} carrier
 * @param {string} remark
 * @param {Array<{item_id:number, quantity:number}>} entries
 */
async function create(contractId, shipmentId, expressNo, carrier, remark, entries) {
  await assertContractWritable(contractId);

  const shipment = first(await query('SELECT id FROM shipments WHERE id = ? AND contract_id = ?', [shipmentId, contractId]));
  if (!shipment) throw new Error('发货记录不存在或不属于该项目');

  return transaction(async () => {
    const existing = first(await query(
      'SELECT id FROM shipment_express WHERE shipment_id = ? AND express_no = ?',
      [shipmentId, expressNo]
    ));

    if (existing) {
      // 合并：同一货物以本次传入的数量为准；未传入的旧货物保留
      await validateEntries(shipmentId, entries, existing.id);
      for (const e of entries) {
        await runInTransaction(
          `INSERT INTO shipment_express_items (express_id, item_id, quantity) VALUES (?, ?, ?)
           ON CONFLICT(express_id, item_id) DO UPDATE SET quantity = excluded.quantity`,
          [existing.id, e.item_id, e.quantity]
        );
      }
      await runInTransaction(
        "UPDATE shipment_express SET carrier = ?, remark = ?, updated_at = datetime('now','localtime') WHERE id = ?",
        [carrier || '', remark || '', existing.id]
      );
      return { id: existing.id, merged: true };
    }

    await validateEntries(shipmentId, entries, null);
    const result = await runInTransaction(
      `INSERT INTO shipment_express (contract_id, shipment_id, express_no, carrier, remark)
       VALUES (?, ?, ?, ?, ?)`,
      [contractId, shipmentId, expressNo, carrier || '', remark || '']
    );
    const expressId = result.lastInsertRowid;
    for (const e of entries) {
      await runInTransaction(
        'INSERT INTO shipment_express_items (express_id, item_id, quantity) VALUES (?, ?, ?)',
        [expressId, e.item_id, e.quantity]
      );
    }
    return { id: expressId, merged: false };
  });
}

/**
 * 编辑运单：单号 / 公司 / 备注 + 覆盖式替换关联货物。
 *
 * @param {number} id
 * @param {object} data { expressNo, carrier, remark, entries }
 */
async function update(id, data) {
  await assertEntityWritable('shipment_express', id);
  const express = first(await query('SELECT id, shipment_id, contract_id FROM shipment_express WHERE id = ?', [id]));
  if (!express) throw new Error('运单不存在');

  return transaction(async () => {
    if (data.entries) {
      await validateEntries(express.shipment_id, data.entries, id);
      await runInTransaction('DELETE FROM shipment_express_items WHERE express_id = ?', [id]);
      for (const e of data.entries) {
        await runInTransaction(
          'INSERT INTO shipment_express_items (express_id, item_id, quantity) VALUES (?, ?, ?)',
          [id, e.item_id, e.quantity]
        );
      }
    }
    // 同一发货单内单号唯一：改号前先查，冲突时给中文提示（
    // 否则会抛出裸的 UNIQUE constraint failed，用户看不懂）
    if (data.expressNo) {
      const dup = first(await query(
        'SELECT id FROM shipment_express WHERE shipment_id = ? AND express_no = ? AND id != ?',
        [express.shipment_id, data.expressNo, id]
      ));
      if (dup) throw new Error(`运单号 ${data.expressNo} 在本发货单中已存在`);
    }
    await runInTransaction(
      `UPDATE shipment_express SET express_no = ?, carrier = ?, remark = ?,
       updated_at = datetime('now','localtime') WHERE id = ?`,
      [data.expressNo, data.carrier || '', data.remark || '', id]
    );
    return { changes: 1 };
  });
}

/**
 * 删除运单。
 *
 * ⚠️ 关联行**显式删除**，不依赖 FK ON DELETE CASCADE：
 *    真实 App 里 db.export() 会把 PRAGMA foreign_keys 关掉，级联不生效，
 *    只删父行会留下指向已删运单的孤儿关联行。
 */
async function remove(id) {
  await assertEntityWritable('shipment_express', id);
  return transaction(async () => {
    await runInTransaction('DELETE FROM shipment_express_items WHERE express_id = ?', [id]);
    const result = await runInTransaction('DELETE FROM shipment_express WHERE id = ?', [id]);
    return { changes: result.changes };
  });
}

/**
 * 清理发货单里已不存在的货物关联行。
 *
 * 背景：编辑发货单会「删旧明细 + 插新明细」重建 shipment_items 行。
 * 运单关联挂在 contract_items（清单项）上，货物被移出本单后关联会悬空 ——
 * 详情页会显示一个本单里已经没有的货物。故在发货单更新后调用本函数清理。
 *
 * @param {number} shipmentId
 * @param {Array<number>} validItemIds 本次发货单明细里仍存在的清单项 id
 */
async function pruneItems(shipmentId, validItemIds) {
  const ids = (validItemIds || []).map(Number).filter(Number.isInteger);
    const rows = await query(
      `SELECT DISTINCT sei.id FROM shipment_express_items sei
       JOIN shipment_express e ON e.id = sei.express_id
       WHERE e.shipment_id = ?`,
      [shipmentId]
    );
    if (rows.length === 0) return { changes: 0 };

    // 本单当前仍存在的清单项 → 保留；其余 → 删除关联行
    let changes = 0;
    if (ids.length === 0) {
      const del = await runInTransaction(
        `DELETE FROM shipment_express_items WHERE express_id IN (
           SELECT id FROM shipment_express WHERE shipment_id = ?)`,
        [shipmentId]
      );
      changes += del.changes;
    } else {
      const placeholders = ids.map(() => '?').join(',');
      const del = await runInTransaction(
        `DELETE FROM shipment_express_items
         WHERE express_id IN (SELECT id FROM shipment_express WHERE shipment_id = ?)
           AND item_id NOT IN (${placeholders})`,
        [shipmentId, ...ids]
      );
      changes += del.changes;
    }

    // 关联行被清空的运单（一个货物都不剩）→ 一并删掉，避免留下空运单
    const orphans = await query(
      `SELECT e.id FROM shipment_express e
       WHERE e.shipment_id = ?
         AND NOT EXISTS (
           SELECT 1 FROM shipment_express_items sei WHERE sei.express_id = e.id)`,
      [shipmentId]
    );
    for (const o of orphans) {
      const del = await runInTransaction('DELETE FROM shipment_express WHERE id = ?', [o.id]);
      changes += del.changes;
    }

  return { changes };
}

/**
 * 删除某发货单下的全部运单（显式清理，不依赖 FK 级联）。
 *
 * 为什么不能只靠 ON DELETE CASCADE：sql.js 的 db.export() 会把
 * PRAGMA foreign_keys 重置为 OFF，而 saveDb() 每次写库都会 export，
 * 因此真实 App 运行时外键级联全程不生效（内存库不 export，故单测看不出来）。
 * 凡是需要「父记录删除后子记录随之消失」的地方都必须显式清理。
 *
 * @param {number} shipmentId
 */
async function removeByShipment(shipmentId) {
  return transaction(async () => {
    const rows = await query('SELECT id FROM shipment_express WHERE shipment_id = ?', [shipmentId]);
    let changes = 0;
    for (const r of rows) {
      // 关联行显式删除（真实 App 里 FK 级联不生效）
      const delLinks = await runInTransaction('DELETE FROM shipment_express_items WHERE express_id = ?', [r.id]);
      changes += delLinks.changes;
      const del = await runInTransaction('DELETE FROM shipment_express WHERE id = ?', [r.id]);
      changes += del.changes;
    }
    return { changes };
  });
}

/**
 * 删除某合同下的全部运单（显式清理，不依赖 FK 级联）。
 * @param {number} contractId
 */
async function removeByContract(contractId) {
  return transaction(async () => {
    const ids = await query('SELECT id FROM shipment_express WHERE contract_id = ?', [contractId]);
    let changes = 0;
    for (const r of ids) {
      // 关联行显式删除（真实 App 里 FK 级联不生效）
      const delLinks = await runInTransaction('DELETE FROM shipment_express_items WHERE express_id = ?', [r.id]);
      changes += delLinks.changes;
      const del = await runInTransaction('DELETE FROM shipment_express WHERE id = ?', [r.id]);
      changes += del.changes;
    }
    return { changes };
  });
}

/**
 * 删除若干清单项在运单里的关联行，并清掉因此变空的运单。
 *
 * 清单项被删时，真实 App 里 FK 级联不生效（见上方说明），
 * 关联行会变成指向已不存在清单项的孤儿，必须显式清理。
 *
 * @param {Array<number>} itemIds
 */
async function removeItemLinks(itemIds) {
  const ids = (itemIds || []).map(Number).filter(Number.isInteger);
  if (ids.length === 0) return { changes: 0 };
  return transaction(async () => {
    const placeholders = ids.map(() => '?').join(',');
    const links = await query(
      `SELECT DISTINCT express_id FROM shipment_express_items WHERE item_id IN (${placeholders})`,
      ids
    );
    if (links.length === 0) return { changes: 0 };

    const del = await runInTransaction(
      `DELETE FROM shipment_express_items WHERE item_id IN (${placeholders})`,
      ids
    );
    let changes = del.changes;

    // 因关联行被清空而变得没有任何货物的运单 → 一并删除
    for (const l of links) {
      const stillThere = await query(
        'SELECT id FROM shipment_express_items WHERE express_id = ?',
        [l.express_id]
      );
      if (stillThere.length === 0) {
        const d = await runInTransaction('DELETE FROM shipment_express WHERE id = ?', [l.express_id]);
        changes += d.changes;
      }
    }
    return { changes };
  });
}

/**
 * 取运单的查快递信息：单号 + 联系电话后四位。
 * 联系电话来自项目基础信息（contracts.contact_phone），取其数字末 4 位。
 *
 * @param {number} id
 */
async function resolveTracking(id) {
  const express = first(await query(
    `SELECT e.id, e.express_no, e.carrier, c.contact_phone
     FROM shipment_express e
     JOIN contracts c ON c.id = e.contract_id
     WHERE e.id = ?`,
    [id]
  ));
  if (!express) throw new Error('运单不存在');
  const digits = String(express.contact_phone || '').replace(/\D/g, '');
  const phoneTail = digits.length >= 4 ? digits.slice(-4) : '';
  return { expressNo: express.express_no, carrier: express.carrier || '', phoneTail };
}

/**
 * 构造快递查询页 URL（主进程构造，渲染层只传 id —— 杜绝参数注入）。
 * @param {string} expressNo
 * @param {string} phoneTail
 */
function buildTrackingUrl(expressNo, phoneTail) {
  const params = [`nu=${encodeURIComponent(expressNo)}`, 'type=auto'];
  if (phoneTail) params.push(`phone=${encodeURIComponent(phoneTail)}`);
  return `${TRACKING_BASE_URL}?${params.join('&')}`;
}

module.exports = {
  create,
  update,
  remove,
  pruneItems,
  removeByShipment,
  removeByContract,
  removeItemLinks,
  resolveTracking,
  buildTrackingUrl,
  TRACKING_BASE_URL,
};