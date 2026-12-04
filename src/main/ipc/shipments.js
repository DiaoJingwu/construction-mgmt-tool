/**
 * ipc/shipments.js — 发货记录 handler（R2 校验 + 转发 service）
 */

const { ipcMain } = require('electron');
const shipmentService = require('../services/shipments');
const {
  requireInt,
  requireString,
  requireObject,
  requireArray,
  requireNumber,
  optionalString,
  optionalInt,
  requireDateString,
  optionalDateString,
} = require('./validate');

function validateShipmentHeader(h, name) {
  requireObject(h, name);
  return {
    recordDate: requireDateString(h.recordDate, `${name}.recordDate`),
    docNo: optionalString(h.docNo, `${name}.docNo`, { max: 200 }),
    customerConfirmed: !!h.customerConfirmed,
    deliveryDate: optionalDateString(h.deliveryDate, `${name}.deliveryDate`),
    serviceEntryDate: optionalDateString(h.serviceEntryDate, `${name}.serviceEntryDate`),
  };
}

function validateShipmentItems(items, name) {
  const arr = requireArray(items, name, { maxLen: 1000 });
  return arr.map((line, i) => {
    requireObject(line, `${name}[${i}]`);
    return {
      item_id: requireInt(line.item_id, `${name}[${i}].item_id`),
      quantity: requireNumber(line.quantity, `${name}[${i}].quantity`),
    };
  });
}

/** 批量导入入参（发货 / 安装共用同一形状）。 */
function validateBatchImports(imports, name) {
  const arr = requireArray(imports, name, { maxLen: 500, nonEmpty: true });
  return arr.map((imp, i) => {
    requireObject(imp, `${name}[${i}]`);
    return {
      date: requireDateString(imp.date, `${name}[${i}].date`),
      items: validateShipmentItems(imp.items, `${name}[${i}].items`),
    };
  });
}

function registerShipmentHandlers() {
  ipcMain.handle('shipment:create', (_event, { contractId, header, items }) => {
    requireInt(contractId, 'contractId');
    return shipmentService.create(
      contractId,
      validateShipmentHeader(header, 'header'),
      validateShipmentItems(items, 'items')
    );
  });

  ipcMain.handle('shipment:update', (_event, { shipmentId, header, items }) => {
    requireInt(shipmentId, 'shipmentId');
    return shipmentService.update(
      shipmentId,
      validateShipmentHeader(header, 'header'),
      validateShipmentItems(items, 'items')
    );
  });

  ipcMain.handle('shipment:remove', (_event, { shipmentId }) => {
    requireInt(shipmentId, 'shipmentId');
    return shipmentService.remove(shipmentId);
  });

  ipcMain.handle('shipment:setConfirmed', (_event, { shipmentId, confirmed }) => {
    requireInt(shipmentId, 'shipmentId');
    return shipmentService.setConfirmed(shipmentId, !!confirmed);
  });

  // 兼容旧通道名（渲染层 batchImport 已存在），加校验
  ipcMain.handle('shipment:batchImport', (_event, { contractId, imports }) => {
    requireInt(contractId, 'contractId');
    return shipmentService.batchImport(contractId, validateBatchImports(imports, 'imports'));
  });
}

module.exports = {
  registerShipmentHandlers,
  validateShipmentHeader,
  validateShipmentItems,
  validateBatchImports,
};
