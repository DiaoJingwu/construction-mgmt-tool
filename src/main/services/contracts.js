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
  'client_rep',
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
 * 生成 IN 列表；空数组用 NULL（永不匹配），避免 `IN ()` 的语法错误。
 */
function inList(ids) {
  return ids.length > 0 ? ids.join(',') : 'NULL';
}

/**
 * 显式清理一个项目的全部业务数据（按依赖顺序，自底向上删）。
 *
 * ⚠️ 为什么必须显式删、不能只靠 ON DELETE CASCADE：
 *    sql.js 的 db.export() 会把 PRAGMA foreign_keys 重置为 OFF，
 *    而 saveDb() 每次写库都会 export → 真实 App 里外键级联全程不生效
 *    （内存库不 export，所以单测是假绿 —— 必须走真实落盘路径验证）。
 *    「父删子应随之消失」的地方一律在 service 层显式清理。
 *
 * 删除顺序：附件 → 上传单关联 → 凭据 → 外协 → 安装 → 运单 → 发货 → 清单项。
 *    被引用方必须先删：outsource_orders.installation_id → installations、
 *    shipment_express.shipment_id → shipments、shipment_items.item_id → contract_items。
 *
 * @returns {Promise<Array<string>>} 被删附件的物理文件相对路径（供事务提交后删文件）
 */
async function purgeContractData(contractId) {
  const idsOf = (sql) => query(sql, [contractId]).map((r) => r.id);
  const shipmentIds = idsOf('SELECT id FROM shipments WHERE contract_id = ?');
  const installationIds = idsOf('SELECT id FROM installations WHERE contract_id = ?');
  const orderIds = idsOf('SELECT id FROM outsource_orders WHERE contract_id = ?');
  const platformIds = idsOf('SELECT id FROM credential_platforms WHERE contract_id = ?');
  const uploadIds = idsOf('SELECT id FROM acceptance_uploads WHERE contract_id = ?');
  const expressIds = idsOf('SELECT id FROM shipment_express WHERE contract_id = ?');

  // 附件（多态引用，表上没有 FK）：先取出物理文件路径，事务提交后再删文件
  const attachmentWhere =
    `(source_type = 'shipment' AND source_id IN (${inList(shipmentIds)}))
        OR (source_type = 'installation' AND source_id IN (${inList(installationIds)}))
        OR (source_type = 'outsource' AND source_id IN (${inList(orderIds)}))
        OR (source_type = 'credential_platform' AND source_id IN (${inList(platformIds)}))
        OR (source_type = 'acceptance_upload' AND source_id IN (${inList(uploadIds)}))`;
  const attachmentRows = query(`SELECT file_path FROM attachments WHERE ${attachmentWhere}`, []);
  await runInTransaction(`DELETE FROM attachments WHERE ${attachmentWhere}`, []);

  // 验收上传单：关联行（多态）+ 单据本身
  // ⚠️ acceptance_upload_items 表只有 (upload_id, source_id)，没有 source_type 列 ——
  //    多态类型在父表 acceptance_uploads.source_type 上，必须经子查询限定。
  await runInTransaction(
    `DELETE FROM acceptance_upload_items
     WHERE upload_id IN (${inList(uploadIds)})
        OR (upload_id IN (SELECT id FROM acceptance_uploads WHERE source_type = 'shipment')
            AND source_id IN (${inList(shipmentIds)}))
        OR (upload_id IN (SELECT id FROM acceptance_uploads WHERE source_type = 'installation')
            AND source_id IN (${inList(installationIds)}))
        OR (upload_id IN (SELECT id FROM acceptance_uploads WHERE source_type = 'outsource')
            AND source_id IN (${inList(orderIds)}))`,
    []
  );
  await runInTransaction('DELETE FROM acceptance_uploads WHERE contract_id = ?', [contractId]);

  // 凭据
  await runInTransaction(`DELETE FROM credential_accounts WHERE platform_id IN (${inList(platformIds)})`, []);
  await runInTransaction('DELETE FROM credential_platforms WHERE contract_id = ?', [contractId]);

  // 外协（outsource_orders.installation_id → installations，必须先删外协）
  await runInTransaction(`DELETE FROM outsource_items WHERE order_id IN (${inList(orderIds)})`, []);
  // 外协单 ↔ 关联记录（v15 新表）：级联不生效，必须显式删
  await runInTransaction(`DELETE FROM outsource_record_links WHERE order_id IN (${inList(orderIds)})`, []);
  await runInTransaction('DELETE FROM outsource_orders WHERE contract_id = ?', [contractId]);

  // 安装
  await runInTransaction(`DELETE FROM installation_items WHERE installation_id IN (${inList(installationIds)})`, []);
  await runInTransaction('DELETE FROM installations WHERE contract_id = ?', [contractId]);

  // 运单
  await runInTransaction(`DELETE FROM shipment_express_items WHERE express_id IN (${inList(expressIds)})`, []);
  await runInTransaction('DELETE FROM shipment_express WHERE contract_id = ?', [contractId]);

  // 发货
  await runInTransaction(`DELETE FROM shipment_items WHERE shipment_id IN (${inList(shipmentIds)})`, []);
  await runInTransaction('DELETE FROM shipments WHERE contract_id = ?', [contractId]);

  // 清单项
  await runInTransaction('DELETE FROM contract_items WHERE contract_id = ?', [contractId]);

  return attachmentRows.map((r) => r.file_path);
}

/**
 * 删除合同（子表业务数据一并显式清理）。
 *
 * 归档项目不可删除：先把项目恢复为进行中，再删。
 */
async function remove(id) {
  await assertContractWritable(id);
  // 运单显式清理：真实 App 里 FK 级联不生效（见 services/express.js 注释）
  const { removeByContract } = require('./express');
  await removeByContract(id);
  const purged = await transaction(async () => {
    const attachmentPaths = await purgeContractData(id);
    const result = await runInTransaction('DELETE FROM contracts WHERE id = ?', [id]);
    return { changes: result.changes, attachmentPaths };
  });
  // 物理文件放在事务提交后删（顺序反了会在回滚时留下「文件没了、记录还在」）
  const { removePhysicalFiles } = require('./acceptanceUploadFiles');
  removePhysicalFiles(purged.attachmentPaths);
  return { changes: purged.changes };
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
