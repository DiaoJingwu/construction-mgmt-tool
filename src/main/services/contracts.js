/**
 * services/contracts.js — 合同业务函数
 *
 * R1：这一层是唯一持有写入 SQL 的地方，渲染层不再有任何写通道。
 * 纯函数，不依赖 electron，可被 Jest 直接单测（用 database.initInMemory()）。
 *
 * ⚠️ transaction() 回调内必须用 runInTransaction（不是 run）：
 *    run() 会调 saveDb() → db.export() 会重置事务状态，导致 COMMIT 失败。
 */

const { query, runInTransaction, transaction } = require('./db');
const { assertContractWritable, VALID_STATUSES } = require('./contractGuard');

/**
 * 合同列表（只读）。
 *
 * ⚠️ SQL 字面量必须逐字保持不变：渲染层与既有测试都用这个字符串匹配查询
 *    （scenario-2.2 用 `sql === '...'` 全等匹配，其余用 includes）。
 *    改动会导致那批用例直接失效。
 */
async function list() {
  return query('SELECT * FROM contracts ORDER BY created_at DESC');
}

/** 合同可编辑元数据字段白名单（R2：防止键名被拼进 SQL）。 */
const CONTRACT_METADATA_FIELDS = [
  'name',
  'contract_no',
  'client_name',
  'signing_org',
  'delivery_address',
  'contact_person',
  'contact_phone',
  'our_rep',
  'project_overview',
];

/** 新建合同。返回新合同 id。 */
async function create(name) {
  return transaction(async () => {
    const result = await runInTransaction(
      'INSERT INTO contracts (name) VALUES (?)',
      [name]
    );
    return { id: result.lastInsertRowid };
  });
}

/**
 * 删除合同（子表经 FK ON DELETE CASCADE 级联删除）。
 *
 * 归档项目不可删除：先把项目恢复为进行中，再删。
 */
async function remove(id) {
  await assertContractWritable(id);
  // 运单显式清理：真实 App 里 FK 级联不生效（见 services/express.js 注释）
  const { removeByContract } = require('./express');
  await removeByContract(id);
  return transaction(async () => {
    const result = await runInTransaction('DELETE FROM contracts WHERE id = ?', [id]);
    return { changes: result.changes };
  });
}

/**
 * 变更项目状态（进行中 ↔ 归档）。
 *
 * 这是归档项目**唯一**放行的写操作：归档后项目内一切写入都被守卫拦住，
 * 但「恢复为进行中」必须能通过。
 *
 * @param {number} id 合同 id
 * @param {'进行中'|'归档'} status 目标状态
 */
async function setStatus(id, status) {
  if (!VALID_STATUSES.includes(status)) {
    throw new Error(`非法的项目状态: ${status}`);
  }
  return transaction(async () => {
    const result = await runInTransaction(
      'UPDATE contracts SET status = ? WHERE id = ?',
      [status, id]
    );
    return { changes: result.changes };
  });
}

/**
 * 重算合同金额。
 * 合同金额 = Σ(total_price) WHERE is_supplement != 1
 * 即"合同内"金额：普通 + 增补，排除合同外（is_supplement = 1）。
 *
 * 注意：本函数不自带 transaction，可被其他 service 在其事务内复用。
 */
async function recalcAmountInTx(contractId) {
  const rows = await query(
    'SELECT SUM(total_price) AS total FROM contract_items WHERE contract_id = ? AND is_supplement != 1',
    [contractId]
  );
  const total = rows[0]?.total || 0;
  await runInTransaction('UPDATE contracts SET contract_amount = ? WHERE id = ?', [total, contractId]);
  return total;
}

/** 对外入口：自带事务。 */
async function recalcAmount(contractId) {
  await assertContractWritable(contractId);
  return transaction(async () => ({ amount: await recalcAmountInTx(contractId) }));
}

/**
 * 更新合同元数据。
 *
 * R2：字段名必须落在 CONTRACT_METADATA_FIELDS 白名单内 —— 键名会被拼进 SQL，
 *     所以 ipc 层与本层各校验一次（纵深防御，不信任调用方）。
 */
async function updateMetadata(id, fields) {
  await assertContractWritable(id);
  const bad = Object.keys(fields).filter(k => !CONTRACT_METADATA_FIELDS.includes(k));
  if (bad.length > 0) {
    throw new Error(`不允许修改的合同字段: ${bad.join(', ')}`);
  }

  const keys = Object.keys(fields).filter(k => fields[k] !== undefined);
  if (keys.length === 0) return { changes: 0 };

  return transaction(async () => {
    const setClauses = keys.map(k => `${k} = ?`);
    const values = keys.map(k => fields[k]);
    const result = await runInTransaction(
      `UPDATE contracts SET ${setClauses.join(', ')} WHERE id = ?`,
      [...values, id]
    );
    return { changes: result.changes };
  });
}

module.exports = {
  CONTRACT_METADATA_FIELDS,
  VALID_STATUSES,
  list,
  create,
  remove,
  setStatus,
  recalcAmount,
  recalcAmountInTx,
  updateMetadata,
};
