/**
 * @jest-environment jsdom
 *
 * 选择器 / 列表类弹窗的「滚动结构」契约
 *
 * 背景（用户原话）：
 *   「安装记录安装录入弹窗里引用发货记录和从合同清单选择跳出的弹窗显示都不全，
 *     滚动轴太多很麻烦，发货记录里也是同样的问题」
 *
 * 改造前的结构（发货/安装/外协三个模块一致）：
 *   .modal-content            没有 .modal-body → 走「整体滚动」分支（overflow-y: auto）
 *     .modal-header            sticky（勉强常驻）
 *     <table>                  没有独立的滚动容器
 *     <div style="text-align:right">  底部按钮不是 .form-actions → 跟着一起滚走
 *   结果：外层弹窗滚 + 表格横向滚 + 底部「确定」滚出去 = 多重滚动轴、内容看不全。
 *
 * 改造后的结构（.modal-content.modal-picker）：
 *   .modal-content.modal-picker   flex 列 + overflow: hidden（自身不滚、不超视口）
 *     .modal-header                直接子元素 → 常驻
 *     .modal-picker-list           唯一的滚动容器（纵向记录 + 横向宽表，表头 sticky）
 *     .form-actions                直接子元素 → 常驻可点
 *
 * 本文件锁两件事：
 *   1) 样式表层面：外层不滚、列表滚、表头 sticky、底部条常驻的规则必须存在且顺序正确；
 *   2) DOM 层面：三个模块的这几类弹窗里，头部/底部条在滚动容器之外、
 *      表格在滚动容器之内、底部「确定」真的能点（点了能生效）。
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ShipmentsTab from '../../renderer/components/ShipmentsTab';
import InstallationsTab from '../../renderer/components/InstallationsTab';
import OutsourceTab from '../../renderer/components/OutsourceTab';
// 需求③：录入/编辑改整页表单；选择器类弹窗仍挂在整页表单内（结构契约不变）
import ShipmentFormPage from '../../renderer/pages/forms/ShipmentFormPage';
import InstallationFormPage from '../../renderer/pages/forms/InstallationFormPage';
import OutsourceFormPage from '../../renderer/pages/forms/OutsourceFormPage';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const CSS = fs.readFileSync(path.join(ROOT, 'renderer', 'styles', 'global.css'), 'utf-8');

/** 去掉注释后按规则块切分（与 modal-action-bar.test.jsx 同一套解析）。 */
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

function hasSelector(rule, wanted) {
  return rule.selector.split(',').map((s) => s.trim()).includes(wanted);
}
function rulesFor(selector) {
  return RULES.filter((r) => hasSelector(r, selector));
}
function ruleIndexOf(selector) {
  return RULES.findIndex((r) => hasSelector(r, selector));
}

/* ------------------------------------------------------------------ */
/* 1) 样式表契约                                                       */
/* ------------------------------------------------------------------ */
describe('选择器弹窗 · 样式表契约', () => {
  test('外层弹窗自身不滚动：.modal-content.modal-picker 是 flex 列 + overflow hidden', () => {
    const rules = rulesFor('.modal-content.modal-picker');
    expect(rules.length).toBeGreaterThan(0);
    const rule = rules[0];
    expect(rule.decls.display).toBe('flex');
    expect(rule.decls['flex-direction']).toBe('column');
    expect(rule.decls.overflow).toBe('hidden');
  });

  test('弹窗整体不超出视口：.modal-content 有 max-height 上限', () => {
    const rule = rulesFor('.modal-content').find((r) => r.decls['max-height']);
    expect(rule).toBeTruthy();
    expect(rule.decls['max-height']).toContain('100vh');
  });

  test('内层列表是唯一的滚动容器：overflow auto + min-height 0 + flex 1 1 auto', () => {
    const rule = rulesFor('.modal-content.modal-picker > .modal-picker-list')[0];
    expect(rule).toBeTruthy();
    expect(rule.decls.overflow).toBe('auto');
    expect(rule.decls['min-height']).toBe('0');
    expect(rule.decls.flex).toBe('1 1 auto');
  });

  test('表头固定：列表内 thead th 是 sticky（横向滚动时行与表头对得上）', () => {
    const rule = rulesFor('.modal-content.modal-picker > .modal-picker-list thead th')[0];
    expect(rule).toBeTruthy();
    expect(rule.decls.position).toBe('sticky');
    expect(rule.decls.top).toBe('0');
  });

  test('头部与底部操作条不参与压缩：flex 0 0 auto', () => {
    const rule = rulesFor('.modal-content.modal-picker > .form-actions')[0];
    expect(rule).toBeTruthy();
    expect(rule.decls.flex).toBe('0 0 auto');
    const headerRule = rulesFor('.modal-content.modal-picker > .modal-header')[0];
    expect(headerRule).toBeTruthy();
    expect(headerRule.decls.flex).toBe('0 0 auto');
  });

  test('选择器弹窗的规则排在「整体滚动」规则之后（否则会被打回 overflow-y: auto）', () => {
    const overall = ruleIndexOf('.modal-content:not(:has(> .modal-body))');
    const picker = ruleIndexOf('.modal-content.modal-picker');
    expect(overall).toBeGreaterThanOrEqual(0);
    expect(picker).toBeGreaterThan(overall);
  });
});

/* ------------------------------------------------------------------ */
/* 2) DOM 契约                                                         */
/* ------------------------------------------------------------------ */

/** 按头部标题找到对应的弹窗本体（嵌套弹窗时上层那个）。 */
function modalByHeader(title) {
  return Array.from(document.querySelectorAll('.modal-content')).find(
    (el) => (el.querySelector('.modal-header')?.textContent || '').includes(title)
  );
}

/**
 * 断言一个选择器弹窗的滚动结构：
 *  - 外层 .modal-content 带 modal-picker
 *  - 头部 / 底部操作条是 .modal-content 的直接子元素，且不在滚动容器里 → 常驻
 *  - 表格在 .modal-picker-list 里 → 横向滚动由列表承担
 *  - 滚动容器唯一：弹窗内没有第二个带内联 overflow 的包裹层
 */
function assertPickerStructure(modal, { expectRows } = {}) {
  expect(modal).toBeTruthy();
  expect(modal.classList.contains('modal-picker')).toBe(true);

  const header = modal.querySelector(':scope > .modal-header');
  const actions = modal.querySelector(':scope > .form-actions');
  const list = modal.querySelector(':scope > .modal-picker-list');

  expect(header).toBeTruthy();
  expect(actions).toBeTruthy();
  expect(list).toBeTruthy();

  // 头部与底部条不在滚动容器内 → 滚动列表时依然常驻可见可点
  expect(list.contains(header)).toBe(false);
  expect(list.contains(actions)).toBe(false);

  // 表格（含表头）在滚动容器内 → 纵向记录滚动 + 横向宽表滚动都发生在列表里
  expect(list.querySelector('table')).toBeTruthy();
  expect(list.querySelector('thead th')).toBeTruthy();

  // 外层没有再套一层可滚动容器（改造前的 inline overflow 包裹层）
  const inlineOverflow = Array.from(modal.children).filter((child) => {
    const s = child.getAttribute('style') || '';
    return /overflow/i.test(s);
  });
  expect(inlineOverflow).toHaveLength(0);

  // 记录全部渲染出来（内容不再被裁掉）
  if (typeof expectRows === 'number') {
    expect(list.querySelectorAll('tbody tr')).toHaveLength(expectRows);
  }
  return { header, actions, list };
}

const mockItems = [
  { id: 1, name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 325, total_price: 3250 },
  { id: 2, name: '支架', spec: 'DS-1212', unit: '个', quantity: 10, unit_price: 35, total_price: 350 },
];

describe('发货记录 · 「从合同清单选择」弹窗', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM shipments WHERE')) return [];
      if (sql.includes('FROM shipment_items si')) return [{ item_id: 1, total: 5 }];
      if (sql.includes('attachments')) return [];
      return [];
    });
  });

  test('外层不整体滚动、列表是滚动容器、底部操作条常驻', async () => {
    render(<ShipmentFormPage contractId={1} items={mockItems} onExit={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: '从合同清单选择' }));

    const modal = await waitFor(() => {
      const m = modalByHeader('选择合同清单项');
      expect(m).toBeTruthy();
      return m;
    });

    const { actions, list } = assertPickerStructure(modal, { expectRows: 2 });
    // 底部条里就是「确定」，且不在滚动容器里 → 永远点得到
    expect(actions.querySelector('button.btn-primary').textContent).toContain('确认');
    expect(list.contains(actions)).toBe(false);
  });

  test('底部「确认」可点：点完选择器关闭、清单项进入整页明细网格', async () => {
    render(<ShipmentFormPage contractId={1} items={mockItems} onExit={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: '从合同清单选择' }));

    const modal = await waitFor(() => {
      const m = modalByHeader('选择合同清单项');
      expect(m).toBeTruthy();
      return m;
    });

    // 勾选第一项再确定
    const checkboxes = modal.querySelectorAll('tbody input[type="checkbox"]');
    fireEvent.click(checkboxes[0]);
    fireEvent.click(screen.getByRole('button', { name: '确认' }));

    await waitFor(() => expect(modalByHeader('选择合同清单项')).toBeFalsy());
    // 选中的设备出现在整页表单的明细网格里（.pageform-gridwrap 承担滚动）
    const entry = document.querySelector('.pageform-gridwrap');
    expect(entry).toBeTruthy();
    expect(entry.querySelector('tbody')).toBeTruthy();
    expect(entry.querySelector('tbody').textContent).toContain('枪机');
  });
});

describe('安装记录 · 「引用发货记录」「从合同清单选择」弹窗', () => {
  const mockInstallations = [
    { id: 1, contract_id: 1, record_date: '2026-02-20', customer_confirmed: 1, remark: '一期', created_at: '2026-02-20 10:00' },
  ];
  const mockShipments = [
    { id: 7, contract_id: 1, record_date: '2026-01-15', customer_confirmed: 1, remark: 'FH-001', created_at: '2026-01-15 10:00', item_count: 2 },
  ];

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM installations WHERE')) return mockInstallations;
      if (sql.includes('FROM installation_items ii')) return [];
      if (sql.includes('FROM shipments s WHERE')) return mockShipments;
      if (sql.includes('SELECT s.*, (SELECT COUNT(*)')) return mockShipments;
      if (sql.includes('FROM shipment_items si')) return [{ item_id: 1, total: 5 }];
      if (sql.includes('attachments')) return [];
      return [];
    });
  });

  test('「引用发货记录」：外层不滚、列表滚、底部「确定/取消」常驻', async () => {
    render(<InstallationFormPage contractId={1} items={mockItems} onExit={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: '引用发货记录' }));

    const modal = await waitFor(() => {
      const m = modalByHeader('引用发货记录');
      expect(m).toBeTruthy();
      return m;
    });

    const { actions } = assertPickerStructure(modal, { expectRows: 1 });
    const labels = Array.from(actions.querySelectorAll('button')).map((b) => b.textContent);
    expect(labels).toContain('取消');
    expect(labels).toContain('确认');
  });

  test('「从合同清单选择」：只列已发货设备，且走同一套滚动结构', async () => {
    render(<InstallationFormPage contractId={1} items={mockItems} onExit={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: '从合同清单选择' }));

    const modal = await waitFor(() => {
      const m = modalByHeader('选择合同清单项');
      expect(m).toBeTruthy();
      return m;
    });

    // 只有已发货的「枪机」在列表里
    const { list } = assertPickerStructure(modal, { expectRows: 1 });
    expect(list.textContent).toContain('枪机');
    expect(list.textContent).not.toContain('支架');
  });
});

describe('外协记录 · 「选择关联记录」弹窗（可多选）', () => {
  const mockInstallations = [
    { id: 9, contract_id: 1, record_date: '2026-03-01', customer_confirmed: 0, remark: '', created_at: '2026-03-01 09:00' },
  ];

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('FROM installations i')) return mockInstallations;
      if (sql.includes('FROM installation_items ii')) return [{ name: '枪机', quantity: 2 }];
      if (sql.includes('FROM outsource_orders o')) return [];
      if (sql.includes('attachments')) return [];
      return [];
    });
  });

  test('选择器弹窗与发货/安装模块保持一致：外层不滚、列表滚、底部条常驻', async () => {
    render(<OutsourceFormPage contractId={1} onExit={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: '选择记录' }));

    const modal = await waitFor(() => {
      const m = modalByHeader('选择关联记录（可多选）');
      expect(m).toBeTruthy();
      return m;
    });

    const { actions } = assertPickerStructure(modal, { expectRows: 1 });
    const labels = Array.from(actions.querySelectorAll('button')).map((b) => b.textContent);
    expect(labels).toContain('取消');
    expect(labels).toContain('确认');
  });
});
