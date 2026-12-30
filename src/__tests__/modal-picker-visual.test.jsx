/**
 * @jest-environment jsdom
 *
 * 选择器 / 导入类弹窗的「视觉契约」（ui-polish 改造后）
 *
 * 背景（2026-12-10，ui-modal-polish 分支）：
 *   发货记录 / 安装记录 / 外协三个模块的选择器与导入类弹窗重做视觉，
 *   目标是：留白成体系、层级清楚、框体完整不裁切、弹窗内搜索框与整体风格一致。
 *   改造前的问题（都是真 bug，不是审美偏好）：
 *     1) 搜索框写死内联样式 width:100% + 通用规则再叠 20px margin
 *        → 实际宽度超出弹窗，被 .modal-picker 的 overflow:hidden 裁掉右侧；
 *     2) .modal-content:not(:has(> .modal-body)) 给所有直接子元素加 20px margin
 *        → .modal-picker-list 自带 border + 圆角就成了「框中框」，且与满幅头尾不对齐；
 *     3) 导入预览把摘要与告警塞进滚动容器 → 告警滚出去就看不见了；
 *     4) 「已选 N 条」孤悬在列表下方，与底部操作条割裂；
 *     5) 「引用发货记录」空数据时同时渲染空表格和「暂无发货记录」→ 两处空态。
 *
 * 本文件锁两件事：
 *   1) 样式表层面：搜索框规格、列表去框中框、满幅块不吃外边距、
 *      底部条计数位、表格字号统一、宽度档 —— 这些规则不许被改回去；
 *   2) DOM 层面：工具条 / 提示区 / 计数 / 空态 的真实结构。
 *
 * 三段式结构契约（头部常驻 + 唯一滚动列表 + 底部条常驻）由
 * modal-picker-scroll.test.jsx 负责，本文件不重复。
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ShipmentFormPage from '../../renderer/pages/forms/ShipmentFormPage';
import InstallationFormPage from '../../renderer/pages/forms/InstallationFormPage';
import ShipmentsTab from '../../renderer/components/ShipmentsTab';
import InstallationsTab from '../../renderer/components/InstallationsTab';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const CSS = fs.readFileSync(path.join(ROOT, 'renderer', 'styles', 'global.css'), 'utf-8');

/** 去掉注释后按规则块切分（与 modal-picker-scroll.test.jsx 同一套解析）。 */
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

function rulesFor(selector) {
  return RULES.filter((r) => r.selector.split(',').map((s) => s.trim()).includes(selector));
}

/** 按头部标题找到对应的弹窗本体。 */
function modalByHeader(title) {
  return Array.from(document.querySelectorAll('.modal-content')).find(
    (el) => (el.querySelector('.modal-header')?.textContent || '').includes(title)
  );
}

const mockItems = [
  { id: 1, name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 325, total_price: 3250, is_supplement: 0 },
  { id: 2, name: '支架', spec: 'DS-1212', unit: '个', quantity: 10, unit_price: 35, total_price: 350, is_supplement: 0 },
];

const mockShipments = [
  { id: 7, contract_id: 1, record_date: '2026-01-15', customer_confirmed: 1, remark: 'FH-001', created_at: '2026-01-15 10:00', item_count: 2 },
];

/* ------------------------------------------------------------------ */
/* 1) 样式表契约                                                       */
/* ------------------------------------------------------------------ */
describe('选择器弹窗 · 视觉契约（样式表）', () => {
  test('搜索框有独立规格：边框 / 圆角 / 焦点环，不再靠内联样式', () => {
    const rule = rulesFor('.modal-search')[0];
    expect(rule).toBeTruthy();
    expect(rule.decls.border).toBeTruthy();
    expect(rule.decls['border-radius']).toBeTruthy();
    // 焦点环（focus-within）是可访问性硬要求，不能只靠浏览器默认 outline
    expect(CSS).toContain('.modal-search:focus-within');
  });

  test('滚动列表不再自带边框与圆角（消除「框中框」），边界由弹窗外壳承担', () => {
    const rule = rulesFor('.modal-content.modal-picker > .modal-picker-list')[0];
    expect(rule).toBeTruthy();
    expect(rule.decls.border).toBeUndefined();
    expect(rule.decls['border-radius']).toBeUndefined();
  });

  test('满幅块（工具条 / 提示区 / 空态）不吃通用左右外边距（--space-5，现值 16px），改由自身 padding 控内缩', () => {
    expect(CSS).toContain(
      '.modal-content.modal-picker > *:not(.modal-header):not(.form-actions)' +
      ':not(.modal-picker-list):not(.picker-toolbar):not(.modal-picker-notice):not(.picker-empty)'
    );
  });

  test('底部操作条左侧有计数位：.form-actions-info 把按钮顶到右边', () => {
    const rule = rulesFor('.form-actions-info')[0];
    expect(rule).toBeTruthy();
    expect(rule.decls['margin-right']).toBe('auto');
  });

  test('选择器表格的字号由样式表统一给出（--text-sm），组件不再写内联 fontSize', () => {
    const rule = rulesFor('.modal-content.modal-picker > .modal-picker-list table')[0];
    expect(rule).toBeTruthy();
    expect(rule.decls['font-size']).toBe('var(--text-sm)');
  });

  test('弹窗宽度档够放下 6–7 列选择器表格', () => {
    expect(parseInt(rulesFor('.modal-md')[0].decls['max-width'], 10)).toBeGreaterThanOrEqual(600);
    expect(parseInt(rulesFor('.modal-lg')[0].decls['max-width'], 10)).toBeGreaterThanOrEqual(900);
  });
});

/* ------------------------------------------------------------------ */
/* 2) DOM 契约：搜索条                                                */
/* ------------------------------------------------------------------ */
describe('选择器弹窗 · 搜索条结构', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM shipments WHERE')) return [];
      if (sql.includes('FROM shipment_items si')) return [{ item_id: 1, total: 5 }];
      if (sql.includes('attachments')) return [];
      return [];
    });
  });

  test('发货·选择合同清单项：工具条直接挂在弹窗下，搜索框无内联样式，带计数', async () => {
    render(<ShipmentFormPage contractId={1} items={mockItems} onExit={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: '从合同清单选择' }));

    const modal = await waitFor(() => {
      const m = modalByHeader('选择合同清单项');
      expect(m).toBeTruthy();
      return m;
    });

    // 工具条是弹窗的直接子级（满幅），不是塞在滚动容器里
    const toolbar = modal.querySelector(':scope > .picker-toolbar');
    expect(toolbar).toBeTruthy();

    // 搜索框：带放大镜图标 + 无内联样式
    const search = toolbar.querySelector('.modal-search');
    expect(search).toBeTruthy();
    expect(search.querySelector('.icon')).toBeTruthy();
    const input = search.querySelector('input');
    expect(input).toBeTruthy();
    expect(input.getAttribute('placeholder')).toContain('搜索设备名称或规格');
    expect(input.getAttribute('style')).toBeFalsy();

    // 计数在工具条右侧
    const meta = toolbar.querySelector('.picker-toolbar-meta');
    expect(meta).toBeTruthy();
    expect(meta.textContent).toMatch(/共 \d+ 项/);

    // 表格字号不再写内联
    const table = modal.querySelector('.modal-picker-list table');
    expect(table).toBeTruthy();
    expect(table.getAttribute('style') || '').not.toMatch(/font-size/i);
  });

  test('搜索框统一形态：有输入时出现清空钮（与共用 SearchInput 同类名），点击清空', async () => {
    render(<ShipmentFormPage contractId={1} items={mockItems} onExit={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: '从合同清单选择' }));

    const modal = await waitFor(() => {
      const m = modalByHeader('选择合同清单项');
      expect(m).toBeTruthy();
      return m;
    });
    const search = modal.querySelector('.modal-search');
    const input = search.querySelector('input');

    // 空值时不出现清空钮（与基准一致：有内容才出现）
    expect(search.querySelector('.search-input-clear')).toBeNull();

    fireEvent.change(input, { target: { value: '枪' } });
    const clearBtn = search.querySelector('.search-input-clear');
    expect(clearBtn).toBeTruthy();
    expect(clearBtn.getAttribute('aria-label')).toBe('清空搜索');

    fireEvent.click(clearBtn);
    await waitFor(() => expect(input.value).toBe(''));
  });

  test('安装·从合同清单选择：同一套搜索条', async () => {
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM installations WHERE')) return [];
      if (sql.includes('FROM installation_items ii')) return [];
      if (sql.includes('FROM shipments s WHERE')) return [];
      if (sql.includes('FROM shipment_items si')) return [{ item_id: 1, total: 5 }];
      if (sql.includes('attachments')) return [];
      return [];
    });

    render(<InstallationFormPage contractId={1} items={mockItems} onExit={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: '从合同清单选择' }));

    const modal = await waitFor(() => {
      const m = modalByHeader('选择合同清单项');
      expect(m).toBeTruthy();
      return m;
    });

    const toolbar = modal.querySelector(':scope > .picker-toolbar');
    expect(toolbar).toBeTruthy();
    expect(toolbar.querySelector('.modal-search input')).toBeTruthy();
    expect(toolbar.querySelector('.picker-toolbar-meta').textContent).toMatch(/共 \d+ 项/);
  });
});

/* ------------------------------------------------------------------ */
/* 3) DOM 契约：底部条计数 / 提示区 / 空态唯一                          */
/* ------------------------------------------------------------------ */
describe('选择器弹窗 · 计数、提示区与空态', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('FROM shipment_items si')) return [{ item_id: 1, total: 5 }];
      if (sql.includes('attachments')) return [];
      return [];
    });
    window.api.dialog.selectExcel.mockReset();
    window.api.excel.parseWorkbook.mockReset();
  });

  test('发货·导出到货确认单改为列表勾选驱动：未勾选时禁用，也没有「选择发货记录」弹窗', async () => {
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('FROM shipment_items si')) return [{ item_id: 1, total: 5 }];
      if (sql.includes('FROM shipments')) return mockShipments;
      if (sql.includes('attachments')) return [];
      return [];
    });

    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    const exportBtn = await screen.findByRole('button', { name: /导出到货确认单/ });

    // 未勾选任何行 → 导出按钮禁用
    expect(exportBtn).toBeDisabled();
    fireEvent.click(exportBtn);

    // 不再有「选择发货记录」多选弹窗
    expect(modalByHeader('选择发货记录')).toBeFalsy();
    expect(screen.queryByText(/选择发货记录/)).toBeNull();
  });

  test('外协·导出外协明细表改为列表勾选驱动：未勾选时禁用，也没有「选择外协记录」弹窗', async () => {
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('FROM outsource_orders o')) return [{
        id: 3, contract_id: 1, order_date: '2026-02-01', outsourcer: '某某安装队',
        is_settled: 0, remark: '', created_at: '2026-02-01 09:00', total_amount: 500,
      }];
      if (sql.includes('FROM outsource_items')) return [{ id: 1, quantity: 2, total_price: 500 }];
      if (sql.includes('attachments')) return [];
      return [];
    });

    const OutsourceTab = require('../../renderer/components/OutsourceTab').default;
    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
    const exportBtn = await screen.findByRole('button', { name: '导出外协明细表' });

    // 未勾选任何行 → 导出按钮禁用
    expect(exportBtn).toBeDisabled();
    fireEvent.click(exportBtn);

    // 不再有「选择外协记录」多选弹窗
    expect(modalByHeader('选择外协记录')).toBeFalsy();
    expect(screen.queryByText(/选择外协记录/)).toBeNull();
  });

  test('安装·引用发货记录：空数据时只渲染一处空态（不再空表 + 空文案同时出现）', async () => {
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM installations WHERE')) return [];
      if (sql.includes('FROM shipments s WHERE')) return [];
      if (sql.includes('FROM shipment_items si')) return [{ item_id: 1, total: 5 }];
      if (sql.includes('attachments')) return [];
      return [];
    });

    render(<InstallationFormPage contractId={1} items={mockItems} onExit={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: '引用发货记录' }));

    const modal = await waitFor(() => {
      const m = modalByHeader('引用发货记录');
      expect(m).toBeTruthy();
      return m;
    });

    expect(modal.querySelector(':scope > .picker-empty')).toBeTruthy();
    expect(modal.querySelector(':scope > .modal-picker-list')).toBeFalsy();
  });

  test('发货·导入预览：摘要与告警常驻在滚动容器之外', async () => {
    window.api.dialog.selectExcel.mockResolvedValue('C:\\test\\import.xlsx');
    window.api.excel.parseWorkbook.mockResolvedValue([
      ['序号', '设备名称', '规格型号', '单位', '合同量', '单价', '总价', '2025-01-15', '2025-03-20'],
      [1, '枪机', 'DS-2CD', '台', 10, 325, 3250, 5, 3],
      [2, '支架', 'DS-1212', '个', 10, 35, 350, 2, ''],
    ]);

    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    fireEvent.click(screen.getByText('导入'));

    const modal = await waitFor(() => {
      const m = modalByHeader('预览导入数据');
      expect(m).toBeTruthy();
      return m;
    });

    // 提示区是弹窗的直接子级
    const notice = modal.querySelector(':scope > .modal-picker-notice');
    expect(notice).toBeTruthy();
    expect(notice.textContent).toMatch(/将创建/);

    // 滚动容器里只有表格，摘要不在里面
    const list = modal.querySelector(':scope > .modal-picker-list');
    expect(list.textContent).not.toMatch(/将创建/);
    expect(list.querySelector('table')).toBeTruthy();
  });
});
