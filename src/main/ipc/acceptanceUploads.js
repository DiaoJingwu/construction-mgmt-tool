/**
 * ipc/acceptanceUploads.js — 验收上传单 handler（R2 校验 + 转发 service）
 *
 * 文件复制在 IPC 层做（service 层只管 DB），复制失败 / service 抛错时
 * 把已复制的文件删掉，保证不留孤儿文件。
 */

const { ipcMain } = require('electron');
const acceptanceUploadService = require('../services/acceptanceUploads');
const { copyIntoDataDir, removePhysicalFiles } = require('../services/acceptanceUploadFiles');
const {
  requireInt,
  requireString,
  requireEnum,
  requireIntArray,
  optionalString,
  requireDateString,
} = require('./validate');

const SOURCE_TYPES = acceptanceUploadService.SOURCE_TYPES;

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
    return {
      path: requireString(s.path, `${name}[${i}].path`, { max: 4096, trim: false }),
      name: optionalString(s.name, `${name}[${i}].name`, { max: 500 }),
    };
  });
}

/** 把外部文件复制进 data/files/；中途失败时把已复制的删掉。 */
function copyAll(sources) {
  const copied = [];
  try {
    for (const s of sources) {
      copied.push(copyIntoDataDir(s.path));
    }
    return copied;
  } catch (e) {
    removePhysicalFiles(copied.map(c => c.filePath));
    throw e;
  }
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

  ipcMain.handle('acceptanceUpload:candidates', (_event, { contractId, sourceType, uploadId }) => {
    requireInt(contractId, 'contractId');
    requireEnum(sourceType, 'sourceType', SOURCE_TYPES);
    return acceptanceUploadService.candidates(contractId, sourceType, uploadId || 0);
  });

  ipcMain.handle('acceptanceUpload:create', (_event, { contractId, sourceType, uploadDate, remark, recordIds, sources }) => {
    requireInt(contractId, 'contractId');
    requireEnum(sourceType, 'sourceType', SOURCE_TYPES);
    requireDateString(uploadDate, 'uploadDate');
    optionalString(remark, 'remark', { max: 500 });
    const ids = requireIntArray(recordIds, 'recordIds', { maxLen: 500, nonEmpty: true });
    const srcs = validateSources(sources, 'sources');

    const copied = copyAll(srcs);
    return withCleanup(copied, acceptanceUploadService.create({
      contractId,
      sourceType,
      uploadDate,
      remark: remark || '',
      recordIds: ids,
      files: copied.map(c => ({ filePath: c.filePath, fileType: c.fileType, originalName: c.originalName })),
    }));
  });

  ipcMain.handle('acceptanceUpload:update', (_event, { uploadId, uploadDate, remark, recordIds, keepAttachmentIds, addSources }) => {
    requireInt(uploadId, 'uploadId');
    requireDateString(uploadDate, 'uploadDate');
    optionalString(remark, 'remark', { max: 500 });
    const ids = requireIntArray(recordIds, 'recordIds', { maxLen: 500, nonEmpty: true });
    const keep = keepAttachmentIds === undefined || keepAttachmentIds === null
      ? []
      : requireIntArray(keepAttachmentIds, 'keepAttachmentIds', { maxLen: 200 });
    const srcs = validateSources(addSources, 'addSources');

    const copied = copyAll(srcs);
    return withCleanup(copied, acceptanceUploadService.update({
      uploadId,
      uploadDate,
      remark: remark || '',
      recordIds: ids,
      keepAttachmentIds: keep,
      addFiles: copied.map(c => ({ filePath: c.filePath, fileType: c.fileType, originalName: c.originalName })),
    }));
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
