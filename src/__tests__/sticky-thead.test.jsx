/**
 * @jest-environment jsdom
 */
/**
 * 表格标题栏（thead）吸顶—— 结构 + 行为契约
 *
 * 用户原话：
 *   「项目管理、报表里以及合同清单里的一个涉及到表格的标题栏，
 *     这些也都需要吸顶。也就是说，我往下划的时候是能够看得到的，
 *     而不是往下滑以后就看不到了。」
 *
 * 背景（为什么原来不行）：
 *   .table-wrap 原本只有 overflow-x: auto。按 CSS 规范，当 overflow-x 非 visible 时，
 *   overflow-y 的 visible 会计算成 auto —— 表格区自身就是一个滚动容器，
 *   thead 的 position: sticky 只能相对它定位；而它没有高度上限、纵向根本不滚动，
 *   表头就只贴在表格最上方，页面向下滚就消失。
 *
 * 解法：让表格区自己承担纵向滚动（overflow: auto + max-height 限高），
 * thead th 用 position: sticky; top: 0 钉在表格区顶部。
 *
 * 本文件锁三件事：
 *   1) 真实 DOM 上的吸顶结构：表头 th 的 position / top / z-index 与不透明底色
 *      （注入真实 global.css 后用 getComputedStyle 读，不是只看类名在不在）；
 *   2) 行为契约：限高后表头所属的滚动容器必须是那个限高的表格区，
 *      而不是页面（页面滚动会把表头滑走）；
 *   3) 回归防护：既有的吸顶工具栏 / 定位高亮 / 弹窗三段式 / 矩阵报表块未被回退。
 */
import React from 'react';
import fs from 'fs';
import path from 'path';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import ModuleNav from '../../jest-module-nav';
import ContractDetail from '../../renderer/pages/ContractDetail';
import ContractsPage from '../../renderer/pages/ContractsPage';
import AppShell from '../../renderer/components/AppShell';

const ROOT = path.join(__dirname, '..', '..');
const CSS_PATH = path.join(ROOT, 'renderer', 'styles', 'global.css');
const CSS = fs.readFileSync(CSS_PATH, 'utf8');

/* ------------------------------------------------------------------ */
/* 样式表注入：jsdom 不解析 var()，先把令牌展开再注入        */
/* ------------------------------------------------------------------ */

/** 取 :root 中的自定义属性（跳过注释）。 */
function rootTokens(css) {
  const block = css.match(/:root\s*\{([\s\S]*?)\}/);
  const tokens = {};
  if (!block) return tokens;
  block[1]
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(';')
    .forEach((decl) => {
      const i = decl.indexOf(':');
      if (i < 0) return;
      const name = decl.slice(0, i).trim();
      if (!name.startsWith('--')) return;
      tokens[name] = decl.slice(i + 1).trim();
    });
  return tokens;
}

const TOKENS = rootTokens(CSS);
const RESOLVED_CSS = CSS.replace(
  /var\(\s*(--[a-z0-9-]+)\s*\)/g,
  (m, name) => (TOKENS[name] !== undefined ? TOKENS[name] : m)
);

/** 把真实样式表注入文档，让 getComputedStyle 能读到真实值。 */
function injectStylesheet() {
  const style = document.createElement('style');
  style.textContent = RESOLVED_CSS;
  document.head.appendChild(style);
  return style;
}

/** rgba(a, b, c, d) / rgb(a, b, c) → 透明度 0..1 */
function alphaOf(color) {
  if (!color) return 0;
  const m = String(color).match(/rgba?\(([^)]+)\)/);
  if (!m) return 0;
  const parts = m[1].split(',').map((s) => parseFloat(s.trim()));
  if (parts.length < 4) return 1;
  return parts[3];
}

/* ------------------------------------------------------------------ */
/* 渲染基座                                                        */
/* ------------------------------------------------------------------ */

let dbItems = [];

function setupItemMocks() {
  dbItems = [
    {
      id: 11, contract_id: 1, sort_order: 1, category: '电气', name: '既有设备A',
      spec: 'A-1', unit: '台', quantity: 1, unit_price: 100, total_price: 100,
      is_supplement: 0, remark: '',
    },
  ];
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('SELECT * FROM contracts')) {
      return [{ id: 1, name: '测试项目', contract_amount: 100, status: '进行中' }];
    }
    if (sql.includes('SELECT * FROM contract_items')) return dbItems;
    if (sql.includes('SUM(total_price)')) {
      return [{ total: dbItems.reduce((s, i) => s + (i.total_price || 0), 0) }];
    }
    return [];
  });
}

function renderDetail() {
  return render(
    <MemoryRouter initialEntries={['/contract/1']}>
      <ModuleNav />
      <Routes>
        <Route path="/contract/:id" element={<ContractDetail />} />
      </Routes>
    </MemoryRouter>
  );
}

function setupContractMocks() {
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('SELECT * FROM contracts')) {
      return [{
        id: 1, name: '海怡英济项目', contract_no: 'XM-001',
        client_name: '海怡建设单位', contract_amount: 100000,
        status: '进行中', created_at: '2026-01-15',
      }];
    }
    return [];
  });
}

function renderContractsPage() {
  return render(
    <MemoryRouter initialEntries={['/contracts']}>
      <AppShell>
        <Routes>
          <Route path="/contracts" element={<ContractsPage />} />
          <Route path="/contract/:id" element={<div>合同详情页</div>} />
        </Routes>
      </AppShell>
    </MemoryRouter>
  );
}

beforeAll(() => {
  injectStylesheet();
});

afterEach(() => {
  cleanup();
});

/* ================================================================== */
/* 1. 真实 DOM 上的吸顶结构                                                 */
/* ================================================================== */
describe('表格标题栏吸顶 · 真实 DOM 结构', () => {
  test('合同清单页：表头 th 真的是 sticky + top 0，且底色不透明', async () => {
    setupItemMocks();
    renderDetail();

    const btn = await screen.findByRole('button', { name: '新增清单项' });
    const wrap = btn.closest('.toolbar').parentElement.querySelector('.table-wrap-scroll');
    expect(wrap).toBeTruthy();

    const th = wrap.querySelector('thead th');
    expect(th).toBeTruthy();

    const cs = window.getComputedStyle(th);
    expect(cs.position).toBe('sticky');
    expect(cs.top).toBe('0px');
    // 表头必须有不透明底色，否则行内容会从表头下面透出来
    expect(alphaOf(cs.backgroundColor)).toBeGreaterThan(0.99);
  });

  test('项目管理页：表头 th 真的是 sticky + top 0，且底色不透明', async () => {
    setupContractMocks();
    renderContractsPage();

    await screen.findAllByText('海怡英济项目');
    const wrap = document.querySelector('.table-wrap-scroll');
    expect(wrap).toBeTruthy();

    const th = wrap.querySelector('thead th');
    expect(th).toBeTruthy();

    const cs = window.getComputedStyle(th);
    expect(cs.position).toBe('sticky');
    expect(cs.top).toBe('0px');
    expect(alphaOf(cs.backgroundColor)).toBeGreaterThan(0.99);
  });

  test('表头的 z-index 低于页面吸顶工具栏（表头不会把工具栏顶走）', async () => {
    setupItemMocks();
    renderDetail();

    const btn = await screen.findByRole('button', { name: '新增清单项' });
    const toolbar = btn.closest('.toolbar');
    const wrap = toolbar.parentElement.querySelector('.table-wrap-scroll');
    const th = wrap.querySelector('thead th');

    const thZ = parseInt(window.getComputedStyle(th).zIndex, 10);
    const toolbarZ = parseInt(window.getComputedStyle(toolbar).zIndex, 10);
    expect(Number.isNaN(thZ)).toBe(false);
    expect(Number.isNaN(toolbarZ)).toBe(false);
    expect(thZ).toBeLessThan(toolbarZ);
    // 工具栏不在表格区内部 → 吸顶不会被它压住
    expect(wrap.contains(toolbar)).toBe(false);
  });
});

/* ================================================================== */
/* 2. 限高后表头仍固定的行为契约                                  */
/* ================================================================== */
describe('表格标题栏吸顶 · 限高后行为', () => {
  test('表格区自身承担纵向滚动（overflow auto + 有限高）', async () => {
    setupItemMocks();
    renderDetail();

    const btn = await screen.findByRole('button', { name: '新增清单项' });
    const wrap = btn.closest('.toolbar').parentElement.querySelector('.table-wrap-scroll');
    const cs = window.getComputedStyle(wrap);

    expect(cs.overflow).toBe('auto');
    // 必须有限高，否则表格区不会产生纵向滚动 → 表头无法吸住
    expect(cs.maxHeight).not.toBe('');
    expect(cs.maxHeight).not.toBe('none');
  });

  test('表头的滚动容器就是那个限高的表格区（不是页面）', async () => {
    setupItemMocks();
    renderDetail();

    const btn = await screen.findByRole('button', { name: '新增清单项' });
    const wrap = btn.closest('.toolbar').parentElement.querySelector('.table-wrap-scroll');
    const th = wrap.querySelector('thead th');

    // 从 th 向上找最近的滚动容器：sticky 相对它定位
    let scroller = th.parentElement;
    while (scroller && scroller !== document.body) {
      const ov = window.getComputedStyle(scroller).overflow;
      if (ov === 'auto' || ov === 'scroll') break;
      scroller = scroller.parentElement;
    }

    // sticky 必须对着一个能纵向滚动的容器 —— 它就是限高的表格区
    expect(scroller).toBe(wrap);
    expect(window.getComputedStyle(scroller).maxHeight).not.toBe('none');
  });

  test('项目管理页同样是限高的自滚动容器', async () => {
    setupContractMocks();
    renderContractsPage();

    await screen.findAllByText('海怡英济项目');
    const wrap = document.querySelector('.table-wrap-scroll');
    const cs = window.getComputedStyle(wrap);

    expect(cs.overflow).toBe('auto');
    expect(cs.maxHeight).not.toBe('none');
    expect(window.getComputedStyle(wrap.querySelector('thead th')).position).toBe('sticky');
  });
});

/* ================================================================== */
/* 3. 回归防护：既有契约未被回退                                */
/* ================================================================== */
describe('表格标题栏吸顶 · 既有契约未被回退', () => {
  test('global.css 里表头吸顶规则存在（位置 / 顶部偏移 / 层级 / 不透明底色）', () => {
    const m = CSS.match(/\.table-wrap-scroll thead th\s*\{([^}]*)\}/);
    expect(m).not.toBeNull();
    const body = m[1];
    expect(body).toMatch(/position:\s*sticky/);
    expect(body).toMatch(/top:\s*0/);
    expect(body).toMatch(/z-index:\s*\d+/);
    expect(body).toMatch(/background-color:\s*var\(--color-[a-z-]+\)/);
  });

  test('global.css 里表格区限高与滚动规则存在', () => {
    const m = CSS.match(/\.table-wrap-scroll\s*\{([^}]*)\}/);
    expect(m).not.toBeNull();
    expect(m[1]).toMatch(/overflow:\s*auto/);
    expect(m[1]).toMatch(/max-height:\s*calc\(/);
  });

  test('既有吸顶工具栏仍是 sticky + 不透明底 + z-index 20', () => {
    const m = CSS.match(/\.toolbar-sticky\s*\{([^}]*)\}/);
    expect(m).not.toBeNull();
    expect(m[1]).toMatch(/position:\s*sticky/);
    expect(m[1]).toMatch(/top:\s*0/);
    expect(m[1]).toMatch(/z-index:\s*20/);
  });

  test('既有定位高亮（.row-flash > td）仍在', () => {
    expect(CSS).toMatch(/\.row-flash\s*>\s*td\s*\{/);
  });

  test('既有弹窗三段式（.modal-content.modal-picker）仍在', () => {
    const m = CSS.match(/\.modal-content\.modal-picker\s*\{([^}]*)\}/);
    expect(m).not.toBeNull();
    expect(m[1]).toMatch(/overflow:\s*hidden/);
    expect(CSS).toMatch(/\.modal-content\.modal-picker > \.modal-picker-list thead th/);
  });

  /* 报表区块（.matrix-wrap）的形态会在报表分支里演进：
     旧写法是 overflow-x: auto；报表分支（feat/ui-report-filter）为让横向滚动条
     常驻表格区底部、表头固定，改成了 overflow: auto + max-height: 60vh。
     所以这里锁「关键能力」而不是锁「具体写法」—— 两个分支都必须绿，
     合并时也不会因为合法的报表改造而互相打架。 */
  test('既有矩阵报表块（.matrix-wrap）关键能力仍在（写法无关）', () => {
    const m = CSS.match(/\.matrix-wrap\s*\{([^}]*)\}/);
    expect(m).not.toBeNull();
    const body = m[1];

    // 1) 横向滚动容器仍然成立：overflow-x: auto（旧写法）与 overflow: auto（报表分支写法）都算
    expect(body).toMatch(/overflow(?:-x)?:\s*auto/);
    // 报表块的基础外观（边框 / 底色）未被回退
    expect(body).toMatch(/border:/);
    expect(body).toMatch(/background:/);

    // 2) 矩阵表自身的表头 / 斑马纹 / 合计行样式仍在
    expect(CSS).toMatch(/\.matrix-table th\s*\{/);
    expect(CSS).toMatch(/\.matrix-table tbody tr:nth-child\(even\)/);
    expect(CSS).toMatch(/\.matrix-table tfoot/);

    // 3) 表头仍是 sticky：基础 th 规则提供 sticky，报表块不得把 th 打回 static
    const baseTh = CSS.match(/(?:^|\n)th\s*\{([^}]*)\}/);
    expect(baseTh).not.toBeNull();
    expect(baseTh[1]).toMatch(/position:\s*sticky/);
    expect(CSS).not.toMatch(/\.matrix-wrap[^{}]*th[^{]*\{[^}]*position:\s*static/);
  });

  test('报表块未被本任务的滚动限高规则污染', () => {
    const m = CSS.match(/\.matrix-wrap\s*\{([^}]*)\}/);
    expect(m).not.toBeNull();

    // 报表块不得被塞进本任务那套限高口径（报表分支可以有自己的高度口径，如 60vh）
    const limit = (CSS.match(/\.table-wrap-scroll\s*\{[^}]*max-height:\s*([^;]+);/) || [])[1];
    if (limit) expect(m[1]).not.toContain(limit.trim());
    expect(m[1]).not.toMatch(/table-wrap-scroll/);

    // 报表组件的容器也没被挂上本任务的类
    ['ShipmentReport.jsx', 'InstallReport.jsx'].forEach((file) => {
      const src = fs.readFileSync(path.join(ROOT, 'renderer', 'components', file), 'utf8');
      const uses = src.match(/className="[^"]*matrix-wrap[^"]*"/g) || [];
      uses.forEach((cls) => expect(cls).not.toMatch(/table-wrap-scroll/));
    });
  });
});
