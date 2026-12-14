/**
 * ipc/projectFiles.js — 项目文件管理 handler（R2 校验 + 转发 service）
 *
 * 只暴露两个具名动作：
 *   projectFile:create  新增一条文件记录（文件本体已由 file:importFiles 复制进 data/files）
 *   projectFile:remove  删除记录 + 物理文件（单个与批量共用）
 *
 * ⚠️ 渲染层不传 file_type：类型由主进程按扩展名判定（services/projectFiles.js），
 *    渲染层说了不算。
 */

const { ipcMain } = require('electron');
const projectFiles = require('../services/projectFiles');
const {
  requireInt,
  requireObject,
  requireString,
  requireIntArray,
  requireAttachmentPath,
} = require('./validate');

function registerProjectFileHandlers() {
  ipcMain.handle('projectFile:create', (_event, payload) => {
    requireObject(payload, 'payload');
    requireInt(payload.contractId, 'contractId');
    return projectFiles.create(payload.contractId, {
      fileName: requireString(payload.fileName, 'fileName', { max: 500 }),
      filePath: requireAttachmentPath(payload.filePath, 'filePath'),
      // 备注：非必填（undefined / null → 空串），限长与 fileName 一致
      remark: requireString(payload.remark ?? '', 'remark', { max: 500, allowEmpty: true }),
    });
  });

  ipcMain.handle('projectFile:remove', (_event, payload) => {
    requireObject(payload, 'payload');
    const list = requireIntArray(payload.ids, 'ids', { maxLen: 500, nonEmpty: true });
    return projectFiles.remove(list);
  });
}

module.exports = {
  registerProjectFileHandlers,
};
