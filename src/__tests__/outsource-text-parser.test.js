/**
 * 外协工作量文本解析器（纯函数，主进程）
 *
 * 覆盖设计稿 §6 的六类情形：
 *   1. 分组标题只切类别、不成行
 *   2. 「文字 + 月.日」产出日期候选且不落行
 *   3. 「名称 数量*单价=金额」解析 + 金额校验标黄
 *   4. 括号说明段合并到唯一的网线行
 *   5. 读不懂的行被跳过并进提示
 *   6. 类别推断不出 / 越界 → 归「其他费用」并标红
 */

const { parseWorkload, CATEGORIES } = require('../main/services/outsourceTextParser');

describe('外协工作量解析器', () => {
  test('类别枚举有三个值，第三个是「其他费用」', () => {
    expect(CATEGORIES).toEqual(['设备安装费', '安装辅材费', '其他费用']);
  });

  test('分组标题只切换其后各行的类别，自己不成行', () => {
    const r = parseWorkload(
      ['安装辅材费：', '球机安装 2*300=600', '网线 150'].join('\n'),
      CATEGORIES
    );
    expect(r.rows.map((x) => x.name)).toEqual(['球机安装', '网线']);
    expect(r.rows[0].category).toBe('安装辅材费');
    expect(r.rows[1].category).toBe('安装辅材费');
  });

  test('「文字 + 月.日」产出日期候选，不落明细表', () => {
    const r = parseWorkload('上电工作量 12.15', CATEGORIES);
    expect(r.rows).toHaveLength(0);
    expect(r.dateCandidate).toEqual({ month: 12, day: 15 });
    // 提示里必须带「当前年-12-15」，且不是 new Date('12.15') 解析出来的 2001-12-15
    expect(r.hints.some((h) => /\d{4}-12-15/.test(h.text))).toBe(true);
    expect(r.hints.some((h) => h.text.includes('2001-12-15'))).toBe(false);
  });

  test('「名称 数量*单价=金额」落行，数量×单价≠金额标 amount-mismatch', () => {
    const ok = parseWorkload('球机安装 2*300=600', CATEGORIES);
    expect(ok.rows[0]).toMatchObject({
      category: '设备安装费',
      name: '球机安装',
      quantity: 2,
      unitPrice: 300,
      amount: 600,
      remark: '',
    });
    expect(ok.rows[0].flags).toEqual([]);

    const bad = parseWorkload('球机安装 2*300=650', CATEGORIES);
    expect(bad.rows[0].flags).toContain('amount-mismatch');
    expect(bad.hints.some((h) => h.text.includes('金额对不上'))).toBe(true);
  });

  test('「名称 金额」落行，数量/单价为空、金额取该数', () => {
    const r = parseWorkload('网线 150', CATEGORIES);
    expect(r.rows[0]).toMatchObject({
      category: '安装辅材费',
      name: '网线',
      quantity: null,
      unitPrice: null,
      amount: 150,
    });
  });

  test('全文只有一条网线明细时，末尾括号说明段并进该行 remark', () => {
    const r = parseWorkload(
      ['网线 150', '（含税，材料由我方提供）'].join('\n'),
      CATEGORIES
    );
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].remark).toBe('含税，材料由我方提供');
  });

  test('网线明细不止一条时，末尾说明不合并，改为提示', () => {
    const r = parseWorkload(
      ['网线 150', '网线 200', '（含税）'].join('\n'),
      CATEGORIES
    );
    expect(r.rows[0].remark).toBe('');
    expect(r.hints.some((h) => h.text.includes('末尾说明没有对应行'))).toBe(true);
  });

  test('末尾括号说明段跨多行时，整段并进唯一的网线行 remark', () => {
    const r = parseWorkload(
      [
        '网线布线           4*192=768',
        '（楼顶球机网线 39米，',
        '  汽机平台网线 88米，',
        '冷凝器枪机网线65米）',
      ].join('\n'),
      CATEGORIES
    );
    expect(r.rows).toHaveLength(1);
    // 三段长度都在同一行的 remark 里
    expect(r.rows[0].remark).toContain('39米');
    expect(r.rows[0].remark).toContain('88米');
    expect(r.rows[0].remark).toContain('65米');
    // 括号段本身不成行，也不进「没读懂」
    expect(r.hints.some((h) => h.text.includes('没读懂'))).toBe(false);
  });

  test('「路费」这类杂费不随分组走 → 归「其他费用」并标红', () => {
    const r = parseWorkload(
      ['辅材：', '防水箱                1*30=30', '路费                   1*200=200'].join('\n'),
      CATEGORIES
    );
    expect(r.rows[0].category).toBe('安装辅材费');
    expect(r.rows[0].flags).toEqual([]);
    expect(r.rows[1].category).toBe('其他费用');
    expect(r.rows[1].flags).toContain('category-out-of-range');
  });

  test('读不懂的行不落表，进「N 处没读懂」提示', () => {
    const r = parseWorkload(
      ['球机安装 2*300=600', '今天天气不错'].join('\n'),
      CATEGORIES
    );
    expect(r.rows).toHaveLength(1);
    expect(r.hints.some((h) => h.text.includes('1 处没读懂') && h.text.includes('今天天气不错'))).toBe(true);
  });

  test('类别推断不出 → 归「其他费用」并标红', () => {
    const r = parseWorkload('运费 200', CATEGORIES);
    expect(r.rows[0].category).toBe('其他费用');
    expect(r.rows[0].flags).toContain('category-out-of-range');
  });

  test('分组标题不在枚举里且推断不出 → 其后各行归「其他费用」并标红', () => {
    const r = parseWorkload(['运费：', '运费 200'].join('\n'), CATEGORIES);
    expect(r.rows[0].category).toBe('其他费用');
    expect(r.rows[0].flags).toContain('category-out-of-range');
  });

  test('空文本返回空结果，不抛错', () => {
    const r = parseWorkload('', CATEGORIES);
    expect(r.rows).toEqual([]);
    expect(r.dateCandidate).toBeNull();
    expect(Array.isArray(r.hints)).toBe(true);
  });
});
