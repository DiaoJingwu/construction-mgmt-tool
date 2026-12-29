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
  requireNonNegativeNumber,
  optionalString,
  optionalInt,
  requireIntArray,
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
    // v17 单位引用：outsourcer 仍是必填（= 单位名称快照），unitId / 联系人 / 电话快照可选
    unitId: optionalInt(h.unitId, `${name}.unitId`),
    unitContact: optionalString(h.unitContact, `${name}.unitContact`, { max: 100 }),
    unitPhone: optionalString(h.unitPhone, `${name}.unitPhone`, { max: 40 }),
    // 关联记录（安装记录）id 列表 —— 一条外协单可关联多条
    linkedRecordIds: h.linkedRecordIds === undefined || h.linkedRecordIds === null
      ? []
      : requireIntArray(h.linkedRecordIds, `${name}.linkedRecordIds`, { maxLen: 50 }),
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
      quantity: requireNonNegativeNumber(line.quantity, `${name}[${i}].quantity`),
      unit_price: requireNonNegativeNumber(line.unit_price, `${name}[${i}].unit_price`),
      // 「只有金额」的行（数量 0）：amount 缺省 0，给了必须是非负数
      amount: line.amount === undefined || line.amount === null
        ? 0
        : requireNonNegativeNumber(line.amount, `${name}[${i}].amount`),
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
}

module.exports = {
  registerOutsourceHandlers,
  validateOutsourceHeader,
  validateOutsourceItems,
};
