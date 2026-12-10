/**
 * ipc/express.js — 发货运单（快递单号）handler（R2 校验 + 转发 service）
 *
 * R2：渲染层不可信，所有入参在主进程校验。
 * R5/R2：查快递的 URL **在主进程构造**（渲染层只传运单 id），单号经 encodeURIComponent
 *      编码，杜绝参数注入；最终 openExternal 复用 files.js 的 http/https 白名单校验。
 */

const { ipcMain, clipboard, shell } = require('electron');
const expressService = require('../services/express');
const { assertSafeExternalUrl } = require('./files');
const {
  requireInt,
  requireString,
  requireObject,
  requireArray,
  requireNumber,
  optionalString,
} = require('./validate');

/** 单号 / 公司 / 备注的长度上限。 */
const EXPRESS_NO_MAX = 64;
const CARRIER_MAX = 20;
const REMARK_MAX = 500;
const MAX_ITEMS = 200;

/** 校验运单关联的货物明细行。 */
function validateEntries(items, name) {
  const arr = requireArray(items, name, { maxLen: MAX_ITEMS });
  return arr.map((line, i) => {
    requireObject(line, `${name}[${i}]`);
    const quantity = requireNumber(line.quantity, `${name}[${i}].quantity`);
    if (quantity < 0) throw new Error(`${name}[${i}].quantity 不能为负数`);
    return {
      item_id: requireInt(line.item_id, `${name}[${i}].item_id`),
      quantity,
    };
  });
}

function registerExpressHandlers() {
  ipcMain.handle('express:create', (_event, opts) => {
    requireObject(opts, 'opts');
    const contractId = requireInt(opts.contractId, 'contractId');
    const shipmentId = requireInt(opts.shipmentId, 'shipmentId');
    const expressNo = requireString(opts.expressNo, 'expressNo', { max: EXPRESS_NO_MAX });
    const carrier = optionalString(opts.carrier, 'carrier', { max: CARRIER_MAX });
    const remark = optionalString(opts.remark, 'remark', { max: REMARK_MAX });
    const items = validateEntries(opts.items, 'items');
    return expressService.create(contractId, shipmentId, expressNo, carrier, remark, items);
  });

  ipcMain.handle('express:update', (_event, opts) => {
    requireObject(opts, 'opts');
    const id = requireInt(opts.id, 'id');
    const expressNo = requireString(opts.expressNo, 'expressNo', { max: EXPRESS_NO_MAX });
    const carrier = optionalString(opts.carrier, 'carrier', { max: CARRIER_MAX });
    const remark = optionalString(opts.remark, 'remark', { max: REMARK_MAX });
    const items = validateEntries(opts.items, 'items');
    return expressService.update(id, { expressNo, carrier, remark, entries: items });
  });

  ipcMain.handle('express:remove', (_event, opts) => {
    requireObject(opts, 'opts');
    const id = requireInt(opts.id, 'id');
    return expressService.remove(id);
  });

  // 查快递：主进程构造 URL + 复制手机号后四位到剪贴板 + 打开系统浏览器
  // ⚠️ 入参校验必须**同步**抛出（不能把 handler 写成 async）：
  //    async handler 里抛错会变成 Promise rejection，调用方拿不到同步异常。
  ipcMain.handle('express:openTracking', (_event, opts) => {
    requireObject(opts, 'opts');
    const id = requireInt(opts.id, 'id');
    return (async () => {
      const info = await expressService.resolveTracking(id);
      const url = expressService.buildTrackingUrl(info.expressNo, info.phoneTail);
      const safeUrl = assertSafeExternalUrl(url);
      if (info.phoneTail && clipboard && typeof clipboard.writeText === 'function') {
        clipboard.writeText(info.phoneTail);
      }
      await shell.openExternal(safeUrl);
      return { url: safeUrl, phoneTail: info.phoneTail };
    })();
  });
}

module.exports = { registerExpressHandlers, validateEntries };