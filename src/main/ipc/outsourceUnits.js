/**
 * ipc/outsourceUnits.js — 外协单位库 handler（v17，R2 校验 + 转发 service）
 *
 * 单位库是全局数据（不分项目 / 不分合同），所有通道都**没有** contractId 入参。
 */

const { ipcMain } = require('electron');
const outsourceUnits = require('../services/outsourceUnits');
const { requireInt, requireString, optionalString, requireObject } = require('./validate');

/** 单位表单字段校验（新增 / 编辑共用）。 */
function validateUnitFields(fields, name) {
  requireObject(fields, name);
  return {
    name: requireString(fields.name, `${name}.name`, { max: 200 }),
    contact: optionalString(fields.contact, `${name}.contact`, { max: 100 }),
    phone: optionalString(fields.phone, `${name}.phone`, { max: 40 }),
  };
}

function registerOutsourceUnitHandlers() {
  // 全量列表（含停用行），每行带 referenced 标记驱动删除按钮显隐
  ipcMain.handle('outsourceUnit:list', () => outsourceUnits.list());

  ipcMain.handle('outsourceUnit:create', (_event, opts = {}) =>
    outsourceUnits.create(validateUnitFields(opts, 'unit')));

  ipcMain.handle('outsourceUnit:update', (_event, opts = {}) => {
    requireInt(opts.id, 'id');
    const fields = validateUnitFields(opts, 'unit');
    return outsourceUnits.update({ id: opts.id, ...fields });
  });

  // 删除仅对未被引用的单位放行（被引用在 service 层抛错）
  ipcMain.handle('outsourceUnit:remove', (_event, { id }) => {
    requireInt(id, 'id');
    return outsourceUnits.remove(id);
  });

  // 停用 / 启用：isActive 只收 0 / 1（或等价的 true / false）
  ipcMain.handle('outsourceUnit:setStatus', (_event, { id, isActive }) => {
    requireInt(id, 'id');
    if (isActive !== 0 && isActive !== 1 && isActive !== true && isActive !== false) {
      throw new Error('isActive 取值非法');
    }
    return outsourceUnits.setStatus(id, isActive === 1 || isActive === true);
  });
}

module.exports = {
  registerOutsourceUnitHandlers,
  validateUnitFields,
};
