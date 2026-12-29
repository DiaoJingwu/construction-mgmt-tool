/**
 * services/attachments.js — 附件记录业务函数
 *
 * attachments 表是多态表：source_type + source_id 指向发货单 / 安装单 / 外协单 / 凭据平台。
 * 物理文件由 file:* handler 负责（走 paths.resolveAttachmentPathSafe），这里只管 DB 记录。
 *
 * ⚠️ transaction() 回调内必须用 runInTransaction（不是 run）。
 */

const { query, runInTransaction, transaction } = require('./db');
const { assertAttachmentWritable } = require('./contractGuard');

/** 允许的 source_type。 */
const SOURCE_TYPES = ['shipment', 'installation', 'outsource', 'credential_platform', 'acceptance_upload'];

/** 允许的 file_type（excel = 验收上传单确认单附件，2026-12-29 放开）。 */
const FILE_TYPES = ['image', 'pdf', 'word', 'excel'];

/**
 * 新增附件记录，返回新 id。
 *
 * ⚠️ SQL 形态刻意与重构前的渲染层保持一致（含字面量），确保这次重构
 *    **零行为变化**、既有回归断言继续有效：
 *    - source_type = 'credential_platform'  → source_type 写字面量，file_type 走参数
 *    - file_type 为 pdf / image            → file_type 写字面量，source_type 走参数
 *    - 其余（如 outsource 的 word 文档）      → 全部走参数
 *    三种形态入库结果完全一致，区别只在 SQL 文本。
 */
async function create(sourceType, sourceId, fileType, filePath, originalName) {
  await assertAttachmentWritable(sourceType, sourceId);
  // 同一来源下同一物理文件不允许重复登记：
  // 重复行会让「附件数 / 缩略图 / 导出」出现重复项，且删除其中一条时另一条会指向已删文件。
  const dup = await query(
    'SELECT id FROM attachments WHERE source_type = ? AND source_id = ? AND file_path = ?',
    [sourceType, sourceId, filePath]
  );
  if (dup.length > 0) {
    throw new Error(`附件重复：${originalName || filePath} 已上传过`);
  }
  return transaction(async () => {
    let result;
    if (sourceType === 'credential_platform') {
      result = await runInTransaction(
        "INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name) VALUES ('credential_platform', ?, ?, ?, ?)",
        [sourceId, fileType, filePath, originalName]
      );
    } else if (fileType === 'pdf' || fileType === 'image') {
      result = await runInTransaction(
        `INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name)
         VALUES (?, ?, '${fileType}', ?, ?)`,
        [sourceType, sourceId, filePath, originalName]
      );
    } else {
      result = await runInTransaction(
        `INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name)
         VALUES (?, ?, ?, ?, ?)`,
        [sourceType, sourceId, fileType, filePath, originalName]
      );
    }
    return { id: result.lastInsertRowid };
  });
}

/** 按 id 删除附件记录。 */
async function remove(id) {
  // 归档项目只读：先按附件行的多态来源反查所属记录，再判定
  const rows = await query('SELECT source_type, source_id FROM attachments WHERE id = ?', [id]);
  if (rows.length > 0) {
    await assertAttachmentWritable(rows[0].source_type, rows[0].source_id);
  }
  return transaction(async () => {
    const result = await runInTransaction('DELETE FROM attachments WHERE id = ?', [id]);
    return { changes: result.changes };
  });
}

/**
 * 按 (source_type, source_id, file_path) 精确删除（上传失败回滚用）。
 *
 * source_type 来自内部枚举（SOURCE_TYPES），不是用户输入；此处以字面量内联，
 * 与重构前渲染层的 SQL 完全一致。
 */
async function removeByPath(sourceType, sourceId, filePath) {
  if (!SOURCE_TYPES.includes(sourceType)) {
    throw new Error(`未知的附件来源类型: ${sourceType}`);
  }
  await assertAttachmentWritable(sourceType, sourceId);
  return transaction(async () => {
    const result = await runInTransaction(
      `DELETE FROM attachments WHERE source_type = '${sourceType}' AND source_id = ? AND file_path = ?`,
      [sourceId, filePath]
    );
    return { changes: result.changes };
  });
}

/** 列出某个来源的全部附件（读接口，供渲染层复用）。 */
async function listBySource(sourceType, sourceId) {
  return query(
    'SELECT * FROM attachments WHERE source_type = ? AND source_id = ?',
    [sourceType, sourceId]
  );
}

module.exports = {
  SOURCE_TYPES,
  FILE_TYPES,
  create,
  remove,
  removeByPath,
  listBySource,
};
