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
 * @param {number} contractId 所属项目
 * @param {{fileName:string, filePath:string, remark?:string}} file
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

  // 备注：非必填，留空即空串（与 fileName 同样限长 500）
  const remark = String(file?.remark ?? '').trim();
  if (remark.length > 500) throw new Error('remark 长度不能超过 500');

  return transaction(async () => {
    const result = await runInTransaction(
      'INSERT INTO project_files (contract_id, file_name, file_path, file_type, remark) VALUES (?, ?, ?, ?, ?)',
      [contractId, fileName, filePath, fileType, remark]
    );
    return { id: result.lastInsertRowid };
  });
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
  remove,
};
