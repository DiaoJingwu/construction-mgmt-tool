/**
 * ipc/contracts.js — 合同与清单项 handler（R2 校验 + 转发 service）
 */

const { ipcMain } = require('electron');
const contractService = require('../services/contracts');
const contractItemService = require('../services/contractItems');
const {
  requireInt,
  requireString,
  requireObject,
  requireAllowedKeys,
  requireArray,
  requireNumber,
  requireNonNegativeNumber,
  optionalString,
  requireEnum,
} = require('./validate');

/** 清单项字段白名单。 */
const ITEM_FIELDS = [
  'category', 'name', 'spec', 'unit', 'quantity', 'unit_price',
  'remark', 'is_supplement', 'sort_order',
];

function validateItem(item, name) {
  requireObject(item, name);
  requireAllowedKeys(item, name, ITEM_FIELDS);
  const out = {
    category: optionalString(item.category, `${name}.category`, { max: 200 }),
    name: requireString(item.name, `${name}.name`, { max: 200 }),
    spec: optionalString(item.spec, `${name}.spec`, { max: 200 }),
    unit: optionalString(item.unit, `${name}.unit`, { max: 50 }),
    quantity: requireNonNegativeNumber(item.quantity, `${name}.quantity`),
    unit_price: requireNonNegativeNumber(item.unit_price, `${name}.unit_price`),
    remark: optionalString(item.remark, `${name}.remark`, { max: 1000 }),
    is_supplement: requireEnum(item.is_supplement, `${name}.is_supplement`, contractItemService.VALID_MARKERS),
  };
  // sort_order 允许缺省（由 service 自行决定时）
  if (item.sort_order !== undefined && item.sort_order !== null) {
    out.sort_order = requireNumber(item.sort_order, `${name}.sort_order`);
  }
  return out;
}

function registerContractHandlers() {
  // 合同列表（只读）——全应用唯一一处加载合同列表（渲染层不再自己查）
  ipcMain.handle('contract:list', () => contractService.list());

  ipcMain.handle('contract:create', (_event, { name }) => {
    const n = requireString(name, 'name', { max: 200 });
    return contractService.create(n);
  });

  ipcMain.handle('contract:remove', (_event, { id }) => {
    requireInt(id, 'id');
    return contractService.remove(id);
  });

  ipcMain.handle('contract:recalcAmount', (_event, { contractId }) => {
    requireInt(contractId, 'contractId');
    return contractService.recalcAmount(contractId);
  });

  // 变更项目状态（进行中 ↔ 归档）——归档项目唯一放行的写操作
  ipcMain.handle('contract:setStatus', (_event, { id, status }) => {
    requireInt(id, 'id');
    const s = requireEnum(status, 'status', contractService.VALID_STATUSES);
    return contractService.setStatus(id, s);
  });

  ipcMain.handle('contract:update', (_event, { id, fields }) => {
    requireInt(id, 'id');
    requireObject(fields, 'fields');
    requireAllowedKeys(fields, 'fields', contractService.CONTRACT_METADATA_FIELDS);

    const clean = {};
    for (const [k, v] of Object.entries(fields)) {
      if (v === undefined) continue;
      clean[k] = k === 'name'
        ? requireString(v, 'name', { max: 200 })
        : optionalString(v, k, { max: 2000 });
    }
    return contractService.updateMetadata(id, clean);
  });

  // --- 清单项 ---
  ipcMain.handle('contractItem:create', (_event, { contractId, item }) => {
    requireInt(contractId, 'contractId');
    const it = validateItem(item, 'item');
    return contractItemService.create(contractId, it);
  });

  ipcMain.handle('contractItem:update', (_event, { id, contractId, fields }) => {
    requireInt(id, 'id');
    requireInt(contractId, 'contractId');
    const f = validateItem(fields, 'fields');
    return contractItemService.update(id, contractId, f);
  });

  ipcMain.handle('contractItem:remove', (_event, { id, contractId, is_supplement, sort_order }) => {
    requireInt(id, 'id');
    requireInt(contractId, 'contractId');
    const opts = {};
    if (is_supplement !== undefined && is_supplement !== null) {
      opts.is_supplement = requireEnum(is_supplement, 'is_supplement', contractItemService.VALID_MARKERS);
    }
    if (sort_order !== undefined && sort_order !== null) {
      opts.sort_order = requireNumber(sort_order, 'sort_order');
    }
    return contractItemService.remove(id, contractId, opts);
  });

  ipcMain.handle('contractItem:bulkDelete', (_event, { ids, contractId }) => {
    const arr = requireArray(ids, 'ids', { maxLen: 1000, nonEmpty: true });
    arr.forEach((v, i) => requireInt(v, `ids[${i}]`));
    requireInt(contractId, 'contractId');
    return contractItemService.bulkDelete(arr, contractId);
  });

  ipcMain.handle('contractItem:bulkMarkSupplement', (_event, { ids, contractId, startSortOrder }) => {
    const arr = requireArray(ids, 'ids', { maxLen: 1000, nonEmpty: true });
    arr.forEach((v, i) => requireInt(v, `ids[${i}]`));
    requireInt(contractId, 'contractId');
    const start = requireNumber(startSortOrder, 'startSortOrder');
    return contractItemService.bulkMarkSupplement(arr, contractId, start);
  });

  ipcMain.handle('contractItem:reorder', (_event, { ids, contractId }) => {
    const arr = requireArray(ids, 'ids', { maxLen: 1000, nonEmpty: true });
    arr.forEach((v, i) => requireInt(v, `ids[${i}]`));
    requireInt(contractId, 'contractId');
    return contractItemService.reorder(arr, contractId);
  });

  ipcMain.handle('contractItem:bulkImport', (_event, { contractId, items }) => {
    requireInt(contractId, 'contractId');
    const arr = requireArray(items, 'items', { maxLen: 5000, nonEmpty: true });
    const clean = arr.map((it, i) => validateItem(it, `items[${i}]`));
    return contractItemService.bulkImport(contractId, clean);
  });
}

module.exports = { registerContractHandlers, validateItem };
