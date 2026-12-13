/**
 * recordAmounts —— 发货 / 安装记录的金额口径（两个页面共用同一套）
 *
 * 金额 = Σ(明细数量 × contract_items.unit_price)
 *
 * **同一个函数被三处调用**，保证三个地方显示的是同一个数：
 *   · 新增 / 编辑弹窗里的实时合计
 *   · 记录详情抽屉里的合计金额
 *   · 列表里的金额列
 *
 * 数量不在这里开列：设备明细单元格里的「×数量」就是本次数量，
 * formatDeviceDetailLine() 在后面补上对侧累计数量（如「已装 3」）。
 */

/** 与合同清单「总价」列一致的金额格式化（千分位 + 最多两位小数）。 */
export function formatCurrency(n) {
  return Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

/** 数量的展示值：去掉浮点噪声（1.1 + 2.2 → 3.3），其余小数位保持原样。 */
export function formatQuantity(n) {
  const v = Number(n) || 0;
  return String(Math.round(v * 10000) / 10000);
}

/** 该记录本次货物的金额合计（本次数量 × 合同项单价）。 */
export function sumRecordValue(rows = []) {
  return (rows || []).reduce(
    (sum, row) => sum + (Number(row && row.quantity) || 0) * (Number(row && row.unit_price) || 0),
    0
  );
}

/** 该记录本次的明细数量合计。 */
export function sumRecordQuantity(rows = []) {
  return (rows || []).reduce((sum, row) => sum + (Number(row && row.quantity) || 0), 0);
}

/** 某合同项截至当前的累计已发货数量（各页字段名不同，这里归一）。 */
export function shippedCumulativeOf(row) {
  if (!row) return 0;
  return Number(row.cumulative_shipped ?? row.cumulative ?? row.shipped_qty) || 0;
}

/** 某合同项截至当前的累计已安装数量。 */
export function installedCumulativeOf(row) {
  if (!row) return 0;
  return Number(row.cumulative_installed) || 0;
}

/**
 * 设备明细的每一项：本次数量 + 对侧累计数量。
 *
 * @param {Array} rows          该记录的明细行
 * @param {'installed'|'shipped'} opposite 对侧口径：已装（发货记录）/ 已发（安装记录）
 * @returns {Array<{name, quantity, oppositeQty, tag}>}
 */
export function deviceDetailParts(rows = [], opposite = 'installed') {
  const list = (rows || []).filter(Boolean);
  const isShipped = opposite === 'shipped';
  const tag = isShipped ? '已发' : '已装';
  const pick = isShipped ? shippedCumulativeOf : installedCumulativeOf;
  return list.map((it) => ({
    name: it.name,
    quantity: it.quantity,
    oppositeQty: pick(it),
    tag,
  }));
}
