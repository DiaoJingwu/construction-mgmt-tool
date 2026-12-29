/**
 * ipc/acceptanceUploads.js — 验收上传单 handler（R2 校验 + 转发 service）
 *
 * 文件复制在 IPC 层做（service 层只管 DB），复制失败 / service 抛错时
 * 把已复制的文件删掉，保证不留孤儿文件。
 */

const { ipcMain } = require('electron');
const acceptanceUploadService = require('../services/acceptanceUploads');
const { copyIntoDataDir, removePhysicalFiles } = require('../services/acceptanceUploadFiles');
const { isAuthorizedPath, getImportedFile } = require('./files');
const { isInsideDataDir, resolveAttachmentPathSafe } = require('../paths');
const {
  requireInt,
  requireString,
  requireEnum,
  requireIntArray,
  optionalString,
  requireDateString,
  requireAttachmentPath,
  requireNonNegativeNumber,
} = require('./validate');

const SOURCE_TYPES = acceptanceUploadService.SOURCE_TYPES;

/**
 * 源文件必须在「本会话授权集合」里（用户经对话框选出或拖拽授权），
 * 或者本来就在 data 目录内（应用自己的附件）。
 *
 * ⚠️ R2/R3：渲染层可以指定任意路径，不能让它变成任意文件读取原语。
 */
function assertSourcePathAllowed(absPath) {
  if (isAuthorizedPath(absPath)) return;
  if (isInsideDataDir(absPath)) return;
  throw new Error('源文件不是本次会话中选中的文件');
}

/** 校验上传源文件数组 → [{ path, name }]。 */
function validateSources(sources, name) {
  if (sources === undefined || sources === null) return [];
  if (!Array.isArray(sources)) {
    throw new Error(`${name} 必须是数组`);
  }
  return sources.map((s, i) => {
    if (typeof s !== 'object' || s === null || Array.isArray(s)) {
      throw new Error(`${name}[${i}] 必须是对象`);
    }
    const p = requireString(s.path, `${name}[${i}].path`, { max: 4096, trim: false });
    assertSourcePathAllowed(p);
    return {
      path: p,
      name: optionalString(s.name, `${name}[${i}].name`, { max: 500 }),
    };
  });
}

/** 把外部文件复制进 data/files/；中途失败时把已复制的删掉。 */
async function copyAll(sources) {
  const copied = [];
  try {
    for (const s of sources) {
      copied.push(await copyIntoDataDir(s.path));
    }
    return copied;
  } catch (e) {
    removePhysicalFiles(copied.map(c => c.filePath));
    throw e;
  }
}

/**
 * 校验「已导入文件」列表 → [{ filePath, fileType, originalName }]。
 *
 * 这些文件是拖拽 / 对话框选中时**已经复制进 data/files** 的（见 file:importFiles），
 * 这里只做引用，不再二次复制。
 *
 * ⚠️ R3：路径必须落在 data 目录内（resolveAttachmentPathSafe 越界抛错）。
 * ⚠️ 只能引用本会话导入登记表里的文件 —— 防止把别的记录已有的附件再挂一份
 *    （同一物理文件被两条记录引用，删掉一条会把另一条的文件一起删掉）。
 */
function validateImportedFiles(files, name) {
  if (files === undefined || files === null) return [];
  if (!Array.isArray(files)) {
    throw new Error(`${name} 必须是数组`);
  }
  return files.map((f, i) => {
    if (typeof f !== 'object' || f === null || Array.isArray(f)) {
      throw new Error(`${name}[${i}] 必须是对象`);
    }
    const p = requireAttachmentPath(f.filePath, `${name}[${i}].filePath`);
    resolveAttachmentPathSafe(p);
    const meta = getImportedFile(p);
    if (!meta) {
      throw new Error(`${name}[${i}] 不是本次导入的文件`);
    }
    if (!meta.fileType) {
      throw new Error(`${name}[${i}] 只支持 PDF / Word / Excel / 图片文件`);
    }
    return { filePath: p, fileType: meta.fileType, originalName: meta.originalName };
  });
}

/**
 * 金额入参：施工金额 / 采购金额。
 *
 * 缺省（undefined / null / ''）按 0 处理 —— 存量上传单没有这两个字段；
 * 传了就必须是**非负的有限数字**（负数会算出负的结算金额）。
 * 「实际结算金额」不入库，不走这里校验。
 */
function optionalAmount(value, name) {
  if (value === undefined || value === null || value === '') return 0;
  return requireNonNegativeNumber(value, name);
}

/** service 抛错时清掉刚复制的文件。 */
function withCleanup(copied, promise) {
  return promise.catch(err => {
    removePhysicalFiles(copied.map(c => c.filePath));
    throw err;
  });
}

function registerAcceptanceUploadHandlers() {
  ipcMain.handle('acceptanceUpload:list', (_event, { contractId, sourceType }) => {
    requireInt(contractId, 'contractId');
    requireEnum(sourceType, 'sourceType', SOURCE_TYPES);
    return acceptanceUploadService.list(contractId, sourceType);
  });

  // 实际发生成本合计：某合同某来源的验收上传单据「施工金额 + 采购金额」总额。
  // 外协口径 = source_type 'outsource'（发货 / 安装验收上传不计入）。
  ipcMain.handle('acceptanceUpload:actualCostTotal', (_event, { contractId, sourceType }) => {
    requireInt(contractId, 'contractId');
    requireEnum(sourceType, 'sourceType', SOURCE_TYPES);
    return acceptanceUploadService.actualCostTotal(contractId, sourceType);
  });

  ipcMain.handle('acceptanceUpload:candidates', (_event, { contractId, sourceType, uploadId }) => {
    requireInt(contractId, 'contractId');
    requireEnum(sourceType, 'sourceType', SOURCE_TYPES);
    return acceptanceUploadService.candidates(contractId, sourceType, uploadId || 0);
  });

  // ⚠️ handler 刻意**不写 async**：入参校验必须同步抛错（R9 既有断言依赖这一点，
  //    async handler 里抛错会变成 Promise rejection，调用方拿不到同步异常）。
  //    只有「复制文件」这一步是异步的（fs.promises），用 .then 串起来。
  ipcMain.handle('acceptanceUpload:create', (_event, { contractId, sourceType, uploadDate, remark, recordIds, sources, files, constructionAmount, purchaseAmount }) => {
    requireInt(contractId, 'contractId');
    requireEnum(sourceType, 'sourceType', SOURCE_TYPES);
    requireDateString(uploadDate, 'uploadDate');
    optionalString(remark, 'remark', { max: 500 });
    const construction = optionalAmount(constructionAmount, 'constructionAmount');
    const purchase = optionalAmount(purchaseAmount, 'purchaseAmount');
    const ids = requireIntArray(recordIds, 'recordIds', { maxLen: 500, nonEmpty: true });
    const srcs = validateSources(sources, 'sources');
    const imported = validateImportedFiles(files, 'files');

    return copyAll(srcs).then((copied) => withCleanup(copied, acceptanceUploadService.create({
      contractId,
      sourceType,
      uploadDate,
      remark: remark || '',
      constructionAmount: construction,
      purchaseAmount: purchase,
      recordIds: ids,
      files: [
        ...copied.map(c => ({ filePath: c.filePath, fileType: c.fileType, originalName: c.originalName })),
        ...imported,
      ],
    })));
  });

  ipcMain.handle('acceptanceUpload:update', (_event, { uploadId, uploadDate, remark, recordIds, keepAttachmentIds, addSources, addFiles, constructionAmount, purchaseAmount }) => {
    requireInt(uploadId, 'uploadId');
    requireDateString(uploadDate, 'uploadDate');
    optionalString(remark, 'remark', { max: 500 });
    const construction = optionalAmount(constructionAmount, 'constructionAmount');
    const purchase = optionalAmount(purchaseAmount, 'purchaseAmount');
    const ids = requireIntArray(recordIds, 'recordIds', { maxLen: 500, nonEmpty: true });
    const keep = keepAttachmentIds === undefined || keepAttachmentIds === null
      ? []
      : requireIntArray(keepAttachmentIds, 'keepAttachmentIds', { maxLen: 200 });
    const srcs = validateSources(addSources, 'addSources');
    const imported = validateImportedFiles(addFiles, 'addFiles');

    return copyAll(srcs).then((copied) => withCleanup(copied, acceptanceUploadService.update({
      uploadId,
      uploadDate,
      remark: remark || '',
      constructionAmount: construction,
      purchaseAmount: purchase,
      recordIds: ids,
      keepAttachmentIds: keep,
      addFiles: [
        ...copied.map(c => ({ filePath: c.filePath, fileType: c.fileType, originalName: c.originalName })),
        ...imported,
      ],
    })));
  });

  ipcMain.handle('acceptanceUpload:remove', (_event, { uploadId }) => {
    requireInt(uploadId, 'uploadId');
    return acceptanceUploadService.remove(uploadId);
  });
}

module.exports = {
  registerAcceptanceUploadHandlers,
  validateSources,
};
