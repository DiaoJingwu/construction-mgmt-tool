/**
 * ipc/attachments.js — 附件记录 handler（R2 校验 + 转发 service）
 */

const { ipcMain } = require('electron');
const attachmentService = require('../services/attachments');
const {
  requireInt,
  requireString,
  optionalString,
  requireEnum,
} = require('./validate');

function registerAttachmentHandlers() {
  ipcMain.handle('attachment:create', (_event, { sourceType, sourceId, fileType, filePath, originalName }) => {
    const st = requireEnum(sourceType, 'sourceType', attachmentService.SOURCE_TYPES);
    requireInt(sourceId, 'sourceId');
    const ft = requireEnum(fileType, 'fileType', attachmentService.FILE_TYPES);
    const fp = requireString(filePath, 'filePath', { max: 4096, trim: false });
    const on = optionalString(originalName, 'originalName', { max: 500 });
    return attachmentService.create(st, sourceId, ft, fp, on);
  });

  ipcMain.handle('attachment:remove', (_event, { id }) => {
    requireInt(id, 'id');
    return attachmentService.remove(id);
  });

  ipcMain.handle('attachment:removeByPath', (_event, { sourceType, sourceId, filePath }) => {
    const st = requireEnum(sourceType, 'sourceType', attachmentService.SOURCE_TYPES);
    requireInt(sourceId, 'sourceId');
    const fp = requireString(filePath, 'filePath', { max: 4096, trim: false });
    return attachmentService.removeByPath(st, sourceId, fp);
  });

  ipcMain.handle('attachment:listBySource', (_event, { sourceType, sourceId }) => {
    const st = requireEnum(sourceType, 'sourceType', attachmentService.SOURCE_TYPES);
    requireInt(sourceId, 'sourceId');
    return attachmentService.listBySource(st, sourceId);
  });
}

module.exports = { registerAttachmentHandlers };
