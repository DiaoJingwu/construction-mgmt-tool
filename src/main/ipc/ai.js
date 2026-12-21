/**
 * ipc/ai.js —— AI / 文本解析类 handler（R2 校验 + 转发）
 *
 * 本轮只有一个**只读**通道：把外协单位发来的工作量文本解析成候选明细行。
 * 解析器是纯函数、不写数据库；入账仍走外协录入弹窗原有的【保存】。
 */

const { ipcMain } = require('electron');
const { parseWorkload, CATEGORIES } = require('../services/outsourceTextParser');
const { requireString } = require('./validate');

function registerAiHandlers() {
  ipcMain.handle('ai:parseWorkload', (_event, { text } = {}) => {
    // 允许空串（渲染层自己先给「请先粘贴内容」提示），但必须是字符串、限长 20000
    const safeText = requireString(text, 'text', { max: 20000, allowEmpty: true });
    return parseWorkload(safeText, CATEGORIES);
  });
}

module.exports = {
  registerAiHandlers,
};
