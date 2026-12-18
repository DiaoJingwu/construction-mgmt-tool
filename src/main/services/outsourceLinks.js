/**
 * services/outsourceLinks.js — 外协单的「关联记录」与自动图片同步
 *
 * 背景（外协弹窗改造）：
 *   外协单原先只能关联**一条**安装记录（outsource_orders.installation_id 单值 + 唯一索引），
 *   图片靠用户在弹窗里手动拖拽上传。现在弹窗里的上传控件下线，
 *   改为「选中关联记录 → 自动把那些记录下面的图片拉过来 → 合并去重展示」。
 *
 * 因此需要一张关联表（outsource_record_links）承载「一条外协单 ↔ 多条关联记录」，
 * 外加一条把关联记录的图片**复制**进本外协单附件的同步逻辑。
 *
 * ⚠️ 为什么是「复制」而不是「共用同一个物理文件」：
 *    删除安装记录时渲染层会 file.deleteFile 把物理图片删掉，
 *    若外协单共用同一份文件，装它的图片会立刻变成「无图」。
 *    复制一份到自己的文件名下，两边生命周期互不影响。
 *
 * ⚠️ 文件名是**确定性**的（outsource_<orderId>_<originAttachmentId>.<ext>），
 *    这样重复保存时能靠附件行是否已存在来判断「这张图复制过了」，
 *    不必给 attachments 表再加溯源列（attachments 表结构保持不变）。
 *
 * ⚠️ transaction() 回调内必须用 runInTransaction（不是 run）。
 */

const fs = require('fs');
/** 异步文件 API：复制走异步，避免大文件把主进程卡住。 */
const fsp = fs.promises;
const path = require('path');

const { query, runInTransaction, transaction } = require('./db');
const { assertEntityWritable } = require('./contractGuard');

// ⚠️ '../paths' 惰性加载：paths.js 在模块加载期就会 require('electron')，
//    而 services 会被测试基座在 setup 阶段加载 —— 那时 electron mock 还没注册。
function paths() {
  return require('../paths');
}

/** 允许关联的记录类型（目前只有安装记录）。 */
const LINK_SOURCE_TYPES = ['installation'];

/** 一条外协单最多关联多少条记录。 */
const MAX_LINKS = 50;

/**
 * 自动复制图片的文件名约定。
 * 与 renderer 侧 `isAutoCopiedImage` 保持一致（渲染层用它把「自动复制的副本」
 * 与「历史手动上传的图片」区分开）。
 */
function autoImageName(orderId, originAttachmentId, ext) {
  return `outsource_${orderId}_${originAttachmentId}${ext || ''}`;
}

/** 自动复制图片的相对路径前缀（含 'files/'）。 */
function autoImagePrefix(orderId) {
  return `files/outsource_${orderId}_`;
}

/**
 * 列出某外协单关联的记录（按用户选择的顺序）。
 * @returns {Promise<Array<{id:number, order_id:number, source_type:string, source_id:number, sort_order:number}>>}
 */
async function listByOrder(orderId) {
  return query(
    'SELECT * FROM outsource_record_links WHERE order_id = ? ORDER BY sort_order, id',
    [orderId]
  );
}

/**
 * 校验关联记录 id 列表：去重（保持顺序）+ 基本合法性。
 * @param {Array<number>} sourceIds
 * @returns {number[]}
 */
function normalizeLinkIds(sourceIds) {
  const out = [];
  for (const raw of sourceIds || []) {
    const id = Number(raw);
    if (!Number.isInteger(id) || id <= 0) {
      throw new Error('关联记录 id 非法');
    }
    if (!out.includes(id)) out.push(id);
  }
  if (out.length > MAX_LINKS) {
    throw new Error(`关联记录最多 ${MAX_LINKS} 条`);
  }
  return out;
}

/**
 * 写入外协单的关联记录（整单替换）。
 *
 * ⚠️ **必须在调用方的事务里执行**（内部只用 runInTransaction），
 *    嵌套 transaction() 会让 sql.js 报 "cannot start a transaction within a transaction"。
 *
 * 校验：
 *   1) 关联记录必须存在且属于同一个合同；
 *   2) 同一条记录不能被两个外协单占用（沿用「一条安装记录只对应一个外协单」的旧口径）。
 *
 * @param {number} orderId
 * @param {number} contractId
 * @param {string} sourceType
 * @param {Array<number>} sourceIds
 */
async function replaceLinksInTx(orderId, contractId, sourceType, sourceIds) {
  if (!LINK_SOURCE_TYPES.includes(sourceType)) {
    throw new Error(`未知的关联记录类型: ${sourceType}`);
  }
  const ids = normalizeLinkIds(sourceIds);

  if (ids.length > 0) {
    const placeholders = ids.map(() => '?').join(',');

    // 1) 记录必须存在且属于当前合同
    const found = await query(
      `SELECT id FROM installations WHERE contract_id = ? AND id IN (${placeholders})`,
      [contractId, ...ids]
    );
    if (found.length !== ids.length) {
      throw new Error('关联的安装记录不存在或不属于当前项目');
    }

    // 2) 排他：同一条记录不能被别的外协单占用
    const busyLinks = await query(
      `SELECT order_id FROM outsource_record_links
       WHERE source_type = ? AND source_id IN (${placeholders}) AND order_id != ?`,
      [sourceType, ...ids, orderId]
    );
    const busyLegacy = await query(
      `SELECT id FROM outsource_orders
       WHERE installation_id IS NOT NULL AND installation_id IN (${placeholders}) AND id != ?`,
      [...ids, orderId]
    );
    if (busyLinks.length > 0 || busyLegacy.length > 0) {
      throw new Error('所选安装记录已被其它外协单关联');
    }
  }

  await runInTransaction('DELETE FROM outsource_record_links WHERE order_id = ?', [orderId]);
  for (let i = 0; i < ids.length; i++) {
    await runInTransaction(
      `INSERT INTO outsource_record_links (order_id, source_type, source_id, sort_order)
       VALUES (?, ?, ?, ?)`,
      [orderId, sourceType, ids[i], i]
    );
  }
  return ids;
}

/**
 * 删掉某外协单的全部关联行。
 *
 * ⚠️ sql.js 的 db.export() 会把 PRAGMA foreign_keys 置 0 → 真实 App 里
 *    ON DELETE CASCADE 不生效，必须在这里显式删。
 */
async function deleteByOrder(orderId) {
  return transaction(async () => {
    const result = await runInTransaction(
      'DELETE FROM outsource_record_links WHERE order_id = ?',
      [orderId]
    );
    return { changes: result.changes };
  });
}

/**
 * 取出某批关联记录下的全部图片（按关联顺序、同一文件路径去重）。
 *
 * @param {Array<{source_type:string, source_id:number}>} links
 * @returns {Promise<Array<{originId:number, file_path:string, original_name:string}>>}
 */
async function collectSourceImages(links) {
  const out = [];
  const seen = new Set();
  for (const link of links || []) {
    const rows = await query(
      `SELECT id, file_path, original_name FROM attachments
       WHERE source_type = ? AND source_id = ? AND file_type = 'image'
       ORDER BY id`,
      [link.source_type, link.source_id]
    );
    for (const row of rows) {
      if (seen.has(row.file_path)) continue; // 去重：同一份文件只算一次
      seen.add(row.file_path);
      out.push({
        originId: row.id,
        file_path: row.file_path,
        original_name: row.original_name,
      });
    }
  }
  return out;
}

/**
 * 把关联记录的图片同步到本外协单（复制物理文件 + 登记附件行）。
 *
 * 幂等：文件名是确定性的，已存在的副本不会重复复制。
 * 取消关联后：来源已不在关联列表里的副本会被删掉（附件行 + 物理文件）。
 * 手动上传的历史图片（文件名不带 outsource_<orderId>_ 前缀）不受影响。
 *
 * @param {number} orderId
 * @returns {Promise<{copied:number, removed:number, failed:string[]}>}
 */
async function syncImages(orderId) {
  await assertEntityWritable('outsource_order', orderId);

  const links = await listByOrder(orderId);
  const desired = await collectSourceImages(links);
  const desiredPaths = new Set(
    desired.map((d) => 'files/' + autoImageName(orderId, d.originId, path.extname(d.file_path)))
  );

  const existing = await query(
    `SELECT id, file_path FROM attachments WHERE source_type = 'outsource' AND source_id = ?`,
    [orderId]
  );
  const existingPaths = new Set(existing.map((a) => a.file_path));

  const result = { copied: 0, removed: 0, failed: [] };
  const prefix = autoImagePrefix(orderId);

  // 1) 清理：来源已取消关联的自动副本
  for (const att of existing) {
    if (!att.file_path.startsWith(prefix)) continue; // 历史手动图片不动
    if (desiredPaths.has(att.file_path)) continue;
    try {
      await removeAutoCopy(att);
      result.removed++;
    } catch (e) {
      result.failed.push(att.file_path);
    }
  }

  // 2) 补齐：关联记录里还没复制过来的图片
  for (const d of desired) {
    const target = 'files/' + autoImageName(orderId, d.originId, path.extname(d.file_path));
    if (existingPaths.has(target)) continue;
    try {
      await copyAttachmentFile(d.file_path, target);
      await transaction(async () => {
        await runInTransaction(
          `INSERT INTO attachments (source_type, source_id, file_type, file_path, original_name)
           VALUES ('outsource', ?, 'image', ?, ?)`,
          [orderId, target, d.original_name || path.basename(d.file_path)]
        );
      });
      existingPaths.add(target);
      result.copied++;
    } catch (e) {
      result.failed.push(d.original_name || d.file_path);
    }
  }

  return result;
}

/** 复制 data 内的附件文件到新的相对路径（目标文件名固定，由调用方给全路径）。 */
async function copyAttachmentFile(srcRelPath, targetRelPath) {
  const p = paths();
  const srcAbs = p.resolveAttachmentPathSafe(srcRelPath);
  const filesDir = p.getFilesDir();
  await fsp.mkdir(filesDir, { recursive: true });
  await fsp.copyFile(srcAbs, path.join(filesDir, path.basename(targetRelPath)));
}

/** 删掉一个自动副本（附件行 + 物理文件）。 */
async function removeAutoCopy(att) {
  try {
    const p = paths();
    const abs = p.resolveAttachmentPathSafe(att.file_path);
    if (fs.existsSync(abs)) fs.unlinkSync(abs);
  } catch (_) {
    // 物理文件不存在 / 路径越界 → 不阻塞附件行的删除
  }
  await transaction(async () => {
    await runInTransaction('DELETE FROM attachments WHERE id = ?', [att.id]);
  });
}

module.exports = {
  LINK_SOURCE_TYPES,
  MAX_LINKS,
  autoImageName,
  autoImagePrefix,
  listByOrder,
  normalizeLinkIds,
  replaceLinksInTx,
  deleteByOrder,
  collectSourceImages,
  syncImages,
};
