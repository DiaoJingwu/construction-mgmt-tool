/**
 * @jest-environment jsdom
 *
 * global.css 契约 —— 通用表格 / 抽屉 / 搜索框 的样式
 * （解析方式照抄 record-list-view.test.jsx 的 parseRules + rule）
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const CSS = fs.readFileSync(path.join(ROOT, 'renderer', 'styles', 'global.css'), 'utf-8');

function parseRules(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  clean.split('}').forEach((chunk) => {
    const i = chunk.indexOf('{');
    if (i < 0) return;
    const selector = chunk.slice(0, i).trim();
    if (!selector) return;
    const decls = {};
    chunk.slice(i + 1).split(';').forEach((d) => {
      const j = d.indexOf(':');
      if (j < 0) return;
      decls[d.slice(0, j).trim()] = d.slice(j + 1).trim();
    });
    rules.push({ selector, decls });
  });
  return rules;
}

const RULES = parseRules(CSS);
function rule(selector) {
  const hit = RULES.find((r) => r.selector === selector);
  return hit ? hit.decls : {};
}

test('通用表格：固定布局、行高 44px、省略号截断', () => {
  expect(rule('.datatable')['table-layout']).toBe('fixed');
  expect(rule('.datatable td')['height']).toBe('44px');
  expect(rule('.datatable .cell-text')['text-overflow']).toBe('ellipsis');
  expect(rule('.datatable .cell-text')['white-space']).toBe('nowrap');
  expect(rule('.datatable .cell-text')['overflow']).toBe('hidden');
});

test('通用表格表头与合同清单同款：浅灰底 + 细边框 + 吸顶', () => {
  const th = rule('.datatable thead th');
  expect(th['position']).toBe('sticky');
  expect(th['top']).toBe('0');
  expect(th['background-color']).toBe('var(--color-surface-muted)');
  expect(th['box-shadow']).toContain('var(--color-border)');
});

test('抽屉：560px 面板、蒙版用语义令牌', () => {
  expect(rule('.record-drawer-panel')['width']).toBe('560px');
  expect(rule('.record-drawer-overlay')['background']).toBe('var(--color-scrim)');
  expect(rule(':root')['--color-scrim']).toBeTruthy();
});

test('搜索框：宽 300px', () => {
  expect(rule('.search-input-wrap')['width']).toBe('300px');
});

test('新增样式段里没有裸 hex（只用语义令牌）', () => {
  const marker = CSS.indexOf('记录列表与详情抽屉改版');
  expect(marker).toBeGreaterThan(-1);
  const tail = CSS.slice(marker);
  const hexes = tail.match(/#[0-9a-fA-F]{3,8}/g) || [];
  expect(hexes).toEqual([]);
});

test('报表表头与合同清单 / 通用表格同底色（浅灰）', () => {
  const reportTh = rule('.matrix-wrap .matrix-table thead th');
  expect(reportTh['background']).toBe('var(--color-surface-muted)');
  expect(reportTh['color']).toBe('var(--color-text-secondary)');
  // 通用表格表头底色与合同清单表头底色是同一个令牌
  expect(rule('.datatable thead th')['background-color'])
    .toBe(rule('.table-wrap-scroll thead th')['background-color']);
});

test('账号管理表头也是浅灰底（与合同清单一致）', () => {
  expect(rule('.credential-table thead th')['background']).toBe('var(--color-surface-muted)');
  expect(rule('.credential-table thead th')['color']).toBe('var(--color-text-secondary)');
});

test('所有列表的表头底色是同一个令牌（合同清单 / 通用表格 / 报表 / 账号管理）', () => {
  const contract = rule('.table-wrap-scroll thead th')['background-color'];
  expect(contract).toBe('var(--color-surface-muted)');
  expect(rule('.datatable thead th')['background-color']).toBe(contract);
  expect(rule('.matrix-wrap .matrix-table thead th')['background']).toBe(contract);
  expect(rule('.credential-table thead th')['background']).toBe(contract);
});
