/**
 * formatDeviceLine —— 明细摘要单元格文案（发货 / 安装记录列表共用）。
 * 原为 ShipmentsTab / InstallationsTab 两份逐字相同的本地实现，2026-12-28 收敛到这一处。
 */

/** 明细摘要：最多列 3 项，超出用「...等 N 项」收尾（单元格内还会再截断一次）。 */
export function formatDeviceLine(items, maxShow = 3) {
  if (!items || items.length === 0) return '暂无明细';
  const shown = items.slice(0, maxShow);
  const text = shown.map((it) => `${it.name} ×${it.quantity}`).join('、');
  if (items.length > maxShow) {
    return `${text} ...等${items.length}项`;
  }
  return text;
}
