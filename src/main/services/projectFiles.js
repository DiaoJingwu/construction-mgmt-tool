/**
 * services/projectFiles.js — 项目文件管理业务函数
 *
 * 项目文件 = 用户按项目（合同）上传的 PDF / Word / Excel / PPT 文件。
 * 记录只保留「文件名称 + 日期」，文件本体落在 data/files（相对路径）。
 *
 * ⚠️ 写 SQL 只在本层（R1）。物理文件删除也在本层做（记录 + 文件一起没），
 *    路径边界一律走 paths.resolveAttachmentPathSafe（R3）。
 *
 * ⚠️ transaction() 回调内必须用 runInTransaction（不是 run）。
 */

const { query, runInTransaction, transaction } = require('./db');
const { assertContractWritable } = require('./contractGuard');

/** 允许的文件类型（对应 file_type 列）。 */
const FILE_TYPES = ['pdf', 'word', 'excel', 'ppt'];

/** 扩展名 → file_type。 */
const EXT_TO_FILE_TYPE = {
  '.pdf': 'pdf',
  '.doc': 'word',
  '.docx': 'word',
  '.xls': 'excel',
  '.xlsx': 'excel',
  '.ppt': 'ppt',
  '.pptx': 'ppt',
};

/** 取小写扩展名（无扩展名返回空串）。 */
function extOf(name) {
  const s = String(name || '');
  const i = s.lastIndexOf('.');
  return i < 0 ? '' : s.slice(i).toLowerCase();
}

/** 由文件名或相对路径判定文件类型；不支持的扩展名返回 null。 */
function fileTypeOf(pathOrName) {
  return EXT_TO_FILE_TYPE[extOf(pathOrName)] || null;
}

/**
 * 新增一条项目文件记录。
 *
 * ⚠️ 备注列已从本模块下线（界面不再有备注入口）：remark 列是 v13 建的历史列，
 *    本函数不再接收 remark，新记录靠列默认值落成空串；存量记录的值保留在库里
 *    （不展示、不清理，清理属独立的迁移任务）。
 *
 * @param {number} contractId 所属项目
 * @param {{fileName:string, filePath:string, fileSize?:number|null}} file
 *        fileSize = 文件字节数（导入时落库；缺省 → NULL，界面显示「—」）
 * @returns {Promise<{id:number}>}
 */
async function create(contractId, file) {
  await assertContractWritable(contractId);

  const fileName = String(file?.fileName || '').trim();
  if (!fileName) throw new Error('fileName 不能为空');
  const filePath = String(file?.filePath || '').trim();
  if (!filePath) throw new Error('filePath 不能为空');
  // ⚠️ 形状校验：只接受 data/files 下的相对路径（file:importFiles 的产物形态）。
  //    绝对路径 / 越界路径一律拒绝 —— 渲染层说了不算。
  if (!/^files\/[A-Za-z0-9._-]+$/.test(filePath)) {
    throw new Error('filePath 必须是 data/files 下的相对路径');
  }

  // 格式白名单在服务层再兜一次：渲染层已经拦过，这里是最后一道闸
  const fileType = fileTypeOf(filePath) || fileTypeOf(fileName);
  if (!fileType) throw new Error('只支持 PDF / Word / Excel / PPT 文件');

  // 文件大小：字节数（导入时由主进程 stat 得到）。缺省 / 非法 → NULL（界面显示「—」）
  let fileSize = null;
  if (file?.fileSize !== null && file?.fileSize !== undefined && file?.fileSize !== '') {
    const n = Number(file.fileSize);
    if (!Number.isInteger(n) || n < 0) throw new Error('fileSize 必须是非负整数');
    fileSize = n;
  }

  return transaction(async () => {
    const result = await runInTransaction(
      'INSERT INTO project_files (contract_id, file_name, file_path, file_type, file_size) VALUES (?, ?, ?, ?, ?)',
      [contractId, fileName, filePath, fileType, fileSize]
    );
    return { id: result.lastInsertRowid };
  });
}

/**
 * 设置 / 取消收藏（文件级星标）。
 *
 * ⚠️ 归档项目只读：按记录反查所属项目再判定（与 remove 同一口径）。
 * @param {number} id       项目文件 id
 * @param {boolean} favorite true = 收藏，false = 取消
 * @returns {Promise<{changes:number}>}
 */
async function setFavorite(id, favorite) {
  const fileId = Number(id);
  if (!Number.isInteger(fileId) || fileId <= 0) throw new Error('id 必须是正整数');
  const flag = favorite ? 1 : 0;

  const rows = query('SELECT id, contract_id FROM project_files WHERE id = ?', [fileId]);
  if (!rows.length) return { changes: 0 };
  await assertContractWritable(rows[0].contract_id);

  const result = await transaction(async () => {
    const r = await runInTransaction(
      'UPDATE project_files SET is_favorite = ? WHERE id = ?',
      [flag, fileId]
    );
    return { changes: r.changes };
  });
  return result;
}

/**
 * 取一条项目文件记录（导出前的取名用）。
 * @param {number} id
 * @returns {object|null}
 */
function queryById(id) {
  const fileId = Number(id);
  if (!Number.isInteger(fileId) || fileId <= 0) return null;
  const rows = query('SELECT id, file_name, file_path FROM project_files WHERE id = ?', [fileId]);
  return rows[0] || null;
}

/**
 * 导出单个项目文件到用户选定的位置（另存）。
 *
 * ⚠️ 复制动作在本层做（写盘不交给渲染层）：
 *   · 源文件路径必须是 `files/<uuid>.<ext>` 形态（相对路径，且扩展名在白名单内）；
 *   · 绝对路径经 paths.resolveAttachmentPathSafe 解析，落在 data 目录内；
 *   · 目标路径由主进程的保存对话框给出（用户在系统对话框里自己选的位置）。
 *
 * @param {number} id        项目文件 id
 * @param {string} destPath  目标绝对路径（主进程保存对话框返回值）
 * @returns {Promise<{path:string}>}
 */
async function exportTo(id, destPath) {
  const fileId = Number(id);
  if (!Number.isInteger(fileId) || fileId <= 0) throw new Error('id 必须是正整数');
  const dest = String(destPath || '').trim();
  if (!dest) throw new Error('destPath 不能为空');

  const rows = query('SELECT id, file_name, file_path FROM project_files WHERE id = ?', [fileId]);
  if (!rows.length) throw new Error('项目文件不存在');
  const row = rows[0];

  // 路径形状：只接受 data/files 下的相对路径（与 create 同一口径）
  const filePath = String(row.file_path || '');
  if (!/^files\/[A-Za-z0-9._-]+$/.test(filePath)) {
    throw new Error('filePath 必须是 data/files 下的相对路径');
  }
  // 扩展名白名单：与上传白名单一致（PDF / Word / Excel / PPT）
  const ext = extOf(filePath);
  if (!EXT_TO_FILE_TYPE[ext]) {
    throw new Error('只支持导出 PDF / Word / Excel / PPT 文件');
  }

  const { resolveAttachmentPathSafe } = require('../paths');
  const fs = require('fs');
  const abs = resolveAttachmentPathSafe(filePath);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    throw new Error('文件不存在');
  }

  fs.copyFileSync(abs, dest);
  return { path: dest };
}

/**
 * 删除项目文件记录**并**删掉物理文件（单个 / 批量同一个入口）。
 * @param {number[]} ids
 * @returns {Promise<{changes:number}>}
 */
async function remove(ids) {
  const list = (Array.isArray(ids) ? ids : [])
    .map((v) => Number(v))
    .filter((v) => Number.isInteger(v) && v > 0);
  if (list.length === 0) return { changes: 0 };

  const placeholders = list.map(() => '?').join(',');
  const rows = query(
    `SELECT id, contract_id, file_path FROM project_files WHERE id IN (${placeholders})`,
    list
  );

  // 归档项目只读：按记录反查所属项目再判定
  const contractIds = [...new Set(rows.map((r) => r.contract_id))];
  for (const cid of contractIds) {
    await assertContractWritable(cid);
  }

  const filePaths = rows.map((r) => r.file_path).filter(Boolean);

  const result = await transaction(async () => {
    const r = await runInTransaction(
      `DELETE FROM project_files WHERE id IN (${placeholders})`,
      list
    );
    return { changes: r.changes };
  });

  // 物理文件放在事务提交后删（顺序反了会在回滚时留下「文件没了、记录还在」）
  removePhysicalFiles(filePaths);

  return result;
}

/**
 * 删掉 data 内的物理文件（路径越界 / 文件不存在直接跳过）。
 * ⚠️ '../paths' 惰性加载：paths.js 在模块加载期就会 require('electron')，
 *    而 services 会被测试基座在 setup 阶段加载 —— 那时 electron mock 还没注册。
 */
function removePhysicalFiles(filePaths) {
  if (!filePaths || filePaths.length === 0) return;
  const fs = require('fs');
  const { resolveAttachmentPathSafe } = require('../paths');
  for (const p of filePaths) {
    try {
      const abs = resolveAttachmentPathSafe(p);
      if (fs.existsSync(abs)) fs.unlinkSync(abs);
    } catch {
      // 路径越界或文件不存在 → 跳过
    }
  }
}

module.exports = {
  FILE_TYPES,
  EXT_TO_FILE_TYPE,
  extOf,
  fileTypeOf,
  create,
  setFavorite,
  queryById,
  exportTo,
  remove,
};
