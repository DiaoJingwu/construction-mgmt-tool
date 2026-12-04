/**
 * ipc/outsource.js — 外协单 handler（R2 校验 + 转发 service）
 */

const { ipcMain } = require('electron');
const outsourceService = require('../services/outsource');
const {
  requireInt,
  requireString,
  requireObject,
  requireArray,
  requireNumber,
  optionalString,
  optionalInt,
  requireDateString,
} = require('./validate');

function validateOutsourceHeader(h, name) {
  requireObject(h, name);
  return {
    outsourcer: requireString(h.outsourcer, `${name}.outsourcer`, { max: 200 }),
    orderDate: requireDateString(h.orderDate, `${name}.orderDate`),
    remark: optionalString(h.remark, `${name}.remark`, { max: 1000 }),
    totalAmount: requireNumber(h.totalAmount, `${name}.totalAmount`),
    installationId: optionalInt(h.installationId, `${name}.installationId`),
  };
}

function validateOutsourceItems(items, name) {
  const arr = requireArray(items, name, { maxLen: 1000 });
  return arr.map((line, i) => {
    requireObject(line, `${name}[${i}]`);
    return {
      category: requireString(line.category, `${name}[${i}].category`, { max: 100 }),
      name: requireString(line.name, `${name}[${i}].name`, { max: 200 }),
      spec: optionalString(line.spec, `${name}[${i}].spec`, { max: 200 }),
      unit: optionalString(line.unit, `${name}[${i}].unit`, { max: 50 }),
      quantity: requireNumber(line.quantity, `${name}[${i}].quantity`),
      unit_price: requireNumber(line.unit_price, `${name}[${i}].unit_price`),
      remark: optionalString(line.remark, `${name}[${i}].remark`, { max: 1000 }),
    };
  });
}

function registerOutsourceHandlers() {
  ipcMain.handle('outsource:create', (_event, { contractId, header, items }) => {
    requireInt(contractId, 'contractId');
    return outsourceService.create(
      contractId,
      validateOutsourceHeader(header, 'header'),
      validateOutsourceItems(items, 'items')
    );
  });

  ipcMain.handle('outsource:update', (_event, { orderId, header, items }) => {
    requireInt(orderId, 'orderId');
    return outsourceService.update(
      orderId,
      validateOutsourceHeader(header, 'header'),
      validateOutsourceItems(items, 'items')
    );
  });

  ipcMain.handle('outsource:remove', (_event, { orderId }) => {
    requireInt(orderId, 'orderId');
    return outsourceService.remove(orderId);
  });

  ipcMain.handle('outsource:setSettled', (_event, { orderId, settled }) => {
    requireInt(orderId, 'orderId');
    return outsourceService.setSettled(orderId, !!settled);
  });
}

module.exports = {
  registerOutsourceHandlers,
  validateOutsourceHeader,
  validateOutsourceItems,
};
