/**
 * services/contractGuard.js — 归档项目只读闸门
 *
 * 背景：项目有「进行中」与「归档」两种状态。归档后项目内的一切写入都必须被拒，
 *      唯一放行的是「变更状态」本身（归档 ↔ 恢复）。
 *
 * 为什么落在 service 层：渲染层隐藏按钮只是体验层。本项目 8 个业务域、约 26 处
 *      写调用点，UI 漏一个入口就会往归档项目写脏数据。service 层是唯一持有
 *      写 SQL 的地方（R1），闸门放这里才是真正可靠的那一层。
 *
 * 纯函数，不依赖 electron，可被 Jest 直接单测。
 */

const { query } = require('./db');

/** 归档状态字面量。 */
const ARCHIVED = '归档';
/** 进行中状态字面量。 */
const ACTIVE = '进行中';
/** 合法状态集合（ipc 层 requireEnum 用同一份）。 */
const VALID_STATUSES = [ACTIVE, ARCHIVED];

/**
 * 判定状态值是否代表「已归档」。
 *
 * 规则：仅 '归档' 视为归档；其余（含历史遗留 '已完成'、空串、null）一律视为进行中。
 * 这样存量数据零改动，不需要 v10 迁移去归一化历史值。
 */
function isArchived(status) {
  return String(status == null ? '' : status).trim() === ARCHIVED;
}

/** 取查询结果里的第一行，没有则返回 null。 */
function first(rows) {
  return rows && rows.length ? rows[0] : null;
}

/**
 * 断言某合同可写。归档 → 抛错。
 *
 * 合同不存在时**放行**：交由后续逻辑按「记录不存在」处理，不改变既有错误语义。
 * @param {number} contractId
 */
async function assertContractWritable(contractId) {
  if (contractId === undefined || contractId === null) return;
  const rows = await query('SELECT status FROM contracts WHERE id = ?', [contractId]);
  const row = first(rows);
  if (!row) return;
  if (isArchived(row.status)) {
    throw new Error('项目已归档，不可修改');
  }
}

/**
 * 实体 → 其所属合同 id 的解析器。
 *
 * ⚠️ 这些表名与列名是**服务层固定字面量**，不是渲染层输入，
 *    所以不违反 R2（键名/表名不得拼进用户可控的 SQL）。
 */
const OWNER_RESOLVERS = {
  shipment: (id) => query('SELECT contract_id FROM shipments WHERE id = ?', [id]),
  installation: (id) => query('SELECT contract_id FROM installations WHERE id = ?', [id]),
  outsource_order: (id) => query('SELECT contract_id FROM outsource_orders WHERE id = ?', [id]),
  contract_item: (id) => query('SELECT contract_id FROM contract_items WHERE id = ?', [id]),
  credential_platform: (id) => query('SELECT contract_id FROM credential_platforms WHERE id = ?', [id]),
  credential_account: (id) => query(
    'SELECT cp.contract_id FROM credential_accounts ca JOIN credential_platforms cp ON ca.platform_id = cp.id WHERE ca.id = ?',
    [id]
  ),
  acceptance_upload: (id) => query('SELECT contract_id FROM acceptance_uploads WHERE id = ?', [id]),
  shipment_express: (id) => query('SELECT contract_id FROM shipment_express WHERE id = ?', [id]),
};

/**
 * 断言某条业务记录可写（按记录反查所属合同）。
 *
 * 覆盖「update / remove 只传记录 id、不传 contractId」的接口形态。
 * 记录不存在时放行（交给后续逻辑报错）。
 *
 * @param {string} entity OWNER_RESOLVERS 的键
 * @param {number} id 记录 id
 */
async function assertEntityWritable(entity, id) {
  const resolver = OWNER_RESOLVERS[entity];
  if (!resolver) throw new Error(`未知的业务实体类型: ${entity}`);
  if (id === undefined || id === null) return;
  const row = first(await resolver(id));
  if (!row) return;
  await assertContractWritable(row.contract_id);
}

/**
 * 附件多态来源 → 实体类型。
 * attachments.source_type 指向发货单 / 安装单 / 外协单 / 凭据平台 / 验收上传单。
 */
const ATTACHMENT_SOURCE_ENTITIES = {
  shipment: 'shipment',
  installation: 'installation',
  outsource: 'outsource_order',
  credential_platform: 'credential_platform',
  acceptance_upload: 'acceptance_upload',
};

/**
 * 断言某附件所属记录可写（上传 / 删除附件前调用）。
 * @param {string} sourceType attachments.source_type
 * @param {number} sourceId 所属记录 id
 */
async function assertAttachmentWritable(sourceType, sourceId) {
  const entity = ATTACHMENT_SOURCE_ENTITIES[sourceType];
  if (!entity) return; // 未知来源类型由 attachments.create 自己报错
  await assertEntityWritable(entity, sourceId);
}

module.exports = {
  ARCHIVED,
  ACTIVE,
  VALID_STATUSES,
  isArchived,
  assertContractWritable,
  assertEntityWritable,
  assertAttachmentWritable,
};
