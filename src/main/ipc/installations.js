/**
 * ipc/installations.js — 安装记录 handler（R2 校验 + 转发 service）
 */

const { ipcMain } = require('electron');
const installationService = require('../services/installations');
const {
  requireInt,
  requireObject,
  requireArray,
  requireNumber,
  optionalString,
  requireDateString,
} = require('./validate');
const { validateBatchImports } = require('./shipments');

function validateInstallationHeader(h, name) {
  requireObject(h, name);
  return {
    recordDate: requireDateString(h.recordDate, `${name}.recordDate`),
    customerConfirmed: !!h.customerConfirmed,
    remark: optionalString(h.remark, `${name}.remark`, { max: 1000 }),
  };
}

function validateInstallationItems(items, name) {
  const arr = requireArray(items, name, { maxLen: 1000 });
  return arr.map((line, i) => {
    requireObject(line, `${name}[${i}]`);
    return {
      item_id: requireInt(line.item_id, `${name}[${i}].item_id`),
      quantity: requireNumber(line.quantity, `${name}[${i}].quantity`),
      position: optionalString(line.position, `${name}[${i}].position`, { max: 500 }),
    };
  });
}

function registerInstallationHandlers() {
  ipcMain.handle('installation:create', (_event, { contractId, header, items }) => {
    requireInt(contractId, 'contractId');
    return installationService.create(
      contractId,
      validateInstallationHeader(header, 'header'),
      validateInstallationItems(items, 'items')
    );
  });

  ipcMain.handle('installation:update', (_event, { recordId, header, items }) => {
    requireInt(recordId, 'recordId');
    return installationService.update(
      recordId,
      validateInstallationHeader(header, 'header'),
      validateInstallationItems(items, 'items')
    );
  });

  ipcMain.handle('installation:remove', (_event, { recordId }) => {
    requireInt(recordId, 'recordId');
    return installationService.remove(recordId);
  });

  ipcMain.handle('installation:setConfirmed', (_event, { recordId, confirmed }) => {
    requireInt(recordId, 'recordId');
    return installationService.setConfirmed(recordId, !!confirmed);
  });

  ipcMain.handle('installation:batchImport', (_event, { contractId, imports }) => {
    requireInt(contractId, 'contractId');
    return installationService.batchImport(contractId, validateBatchImports(imports, 'imports'));
  });
}

module.exports = {
  registerInstallationHandlers,
  validateInstallationHeader,
  validateInstallationItems,
};
