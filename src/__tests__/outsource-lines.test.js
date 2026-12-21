/**
 * 外协费用明细行的取值口径（渲染层共用工具）
 */

const { lineTotal, parseRowsToLines } = require('../../renderer/utils/outsourceLines');

describe('外协明细行工具', () => {
  test('数量大于 0 时金额 = 数量 × 单价（既有口径）', () => {
    expect(lineTotal({ quantity: 2, unit_price: 300 })).toBe(600);
  });

  test('数量为空时金额取该行自带的 amount', () => {
    expect(lineTotal({ quantity: 0, unit_price: 0, amount: 150 })).toBe(150);
  });

  test('什么都没填的行金额是 0', () => {
    expect(lineTotal({ quantity: 0, unit_price: 0 })).toBe(0);
    expect(lineTotal(null)).toBe(0);
  });

  test('parseRowsToLines 把解析结果映射成明细行 state', () => {
    const lines = parseRowsToLines([
      { category: '设备安装费', name: '球机安装', quantity: 2, unitPrice: 300, amount: 600, remark: '', flags: [] },
      { category: '安装辅材费', name: '网线', quantity: null, unitPrice: null, amount: 150, remark: '含税', flags: [] },
    ]);
    expect(lines[0]).toEqual({
      category: '设备安装费', name: '球机安装', spec: '', unit: '',
      quantity: 2, unit_price: 300, amount: 600, remark: '', flags: [],
    });
    expect(lines[1].quantity).toBe(0);
    expect(lines[1].unit_price).toBe(0);
    expect(lines[1].amount).toBe(150);
    expect(lines[1].remark).toBe('含税');
  });

  test('parseRowsToLines 对 null / 非法输入返回空数组', () => {
    expect(parseRowsToLines(null)).toEqual([]);
  });
});
