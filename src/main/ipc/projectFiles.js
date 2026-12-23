/**
 * ipc/projectFiles.js — 项目文件管理 handler（R2 校验 + 转发 service）
 *
 * 只暴露三个具名动作：
 *   projectFile:create       新增一条文件记录（文件本体已由 file:importFiles 复制进 data/files）
 *                            入参：contractId / fileName / filePath / fileSize（字节，可缺省）
 *   projectFile:setFavorite  设置 / 取消收藏（文件级星标）
 *   projectFile:export       导出单个文件到用户选定的位置（另存）
 *   projectFile:remove       删除记录 + 物理文件（单个与批量共用）
 *
 * ⚠️ 渲染层不传 file_type：类型由主进程按扩展名判定（services/projectFiles.js），
 *    渲染层说了不算。
 */

const { ipcMain, dialog } = require('electron');
const path = require('path');
const projectFiles = require('../services/projectFiles');
const {
  requireInt,
  requireObject,
  requireString,
  requireIntArray,
  requireAttachmentPath,
  optionalNonNegativeInt,
  sanitizeFileName,
} = require('./validate');

function registerProjectFileHandlers() {
  ipcMain.handle('projectFile:create', (_event, payload) => {
    requireObject(payload, 'payload');
    requireInt(payload.contractId, 'contractId');
    return projectFiles.create(payload.contractId, {
      fileName: requireString(payload.fileName, 'fileName', { max: 500 }),
      filePath: requireAttachmentPath(payload.filePath, 'filePath'),
      // 文件大小（字节）：导入时落库；缺省 → NULL，界面显示「—」
      fileSize: optionalNonNegativeInt(payload.fileSize, 'fileSize'),
    });
  });

  ipcMain.handle('projectFile:setFavorite', (_event, payload) => {
    requireObject(payload, 'payload');
    requireInt(payload.id, 'id');
    if (typeof payload.favorite !== 'boolean') {
      throw new Error('favorite 必须是布尔值');
    }
    return projectFiles.setFavorite(payload.id, payload.favorite);
  });

  // 导出单个项目文件到用户选定的位置（另存）。
  // 保存对话框在主进程弹出（用户自己选位置），真正的复制与校验在 service 层。
  ipcMain.handle('projectFile:export', async (_event, payload) => {
    requireObject(payload, 'payload');
    requireInt(payload.id, 'id');
    const name = requireString(payload.name ?? '', 'name', { max: 500, allowEmpty: true });
    const row = projectFiles.queryById(payload.id);
    if (!row) throw new Error('项目文件不存在');
    const result = await dialog.showSaveDialog({
      defaultPath: sanitizeFileName(name || row.file_name || '项目文件', 'name', '项目文件'),
      filters: [{ name: '所有文件', extensions: ['*'] }],
    });
    if (result.canceled || !result.filePath) return null;
    return projectFiles.exportTo(payload.id, result.filePath);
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
