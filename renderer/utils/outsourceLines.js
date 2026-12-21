/**
 * outsourceLines —— 外协费用明细行的取值口径（渲染层共用）
 *
 * 为什么单独一个模块：费用明细表有「数量×单价」的行，也有「只有金额」的行
 * （外协粘贴填充解析出来的「名称 金额」行），金额 / 合计 / 保存过滤三处
 * 必须用**同一个**口径，否则会出现「表里显示 150、合计算 0、保存时被丢掉」。
 */

/**
 * 一行明细的金额。
 * 数量 > 0 → 数量 × 单价（既有口径）；数量为空 → 该行自带的 amount（只有金额的行）。
 */
export function lineTotal(line) {
  const quantity = Number(line && line.quantity) || 0;
  const unitPrice = Number(line && line.unit_price) || 0;
  if (quantity > 0) return quantity * unitPrice;
  return Number(line && line.amount) || 0;
}

/**
 * 把主进程解析器返回的 rows 映射成明细表 state 的形状。
 * @param {Array<object>} rows [{ category, name, quantity, unitPrice, amount, remark, flags }]
 */
export function parseRowsToLines(rows) {
  return (rows || []).map((r) => ({
    category: r.category,
    name: r.name,
    spec: '',
    unit: '',
    quantity: r.quantity == null ? 0 : r.quantity,
    unit_price: r.unitPrice == null ? 0 : r.unitPrice,
    amount: Number(r.amount) || 0,
    remark: r.remark || '',
    flags: Array.isArray(r.flags) ? r.flags : [],
  }));
}
