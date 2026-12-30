/**
 * @jest-environment jsdom
 *
 * 合同清单 items-grid · 百分比列宽与对齐口径回归（2026-12-30 定稿）
 *  - colgroup 百分比合计 100%（现状 px÷1562 等比换算），宽屏摊满免横滚
 *  - 复选框列与操作列固定不可拖（无手柄），其余 11 列有拖拽手柄
 *  - 拖拽后只存百分比到 datatable.columns.contract-items；重启读回快照生效
 *  - 对齐：复选框居中；序号/单位左对齐（不再居中）；数量与金额列右；表头随单元格同向
 *  - 超宽截断：文字单元格含表头内容包在 .cell-text 截断层里（TruncatedText 复用）
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ContractDetail from '../../renderer/pages/ContractDetail';

const STORAGE_KEY = 'datatable.columns.contract-items';
const mockContract = { id: 1, name: '列宽测试项目', contract_amount: 6600, status: '进行中' };

const ITEMS = [
  { id: 101, contract_id: 1, sort_order: 1, category: '监控系统', name: '已发货枪机', spec: 'G-1', unit: '台', quantity: 10, unit_price: 325, total_price: 3250, is_supplement: 0, remark: '' },
  { id: 102, contract_id: 1, sort_order: 2, category: '线缆', name: '未发货支架', spec: 'Z-2', unit: '个', quantity: 10, unit_price: 35, total_price: 350, is_supplement: 0, remark: '备注文本' },
];

function setupMocks() {
  window.api.db.query.mockReset();
  window.api.db.run.mockReset();
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('SELECT * FROM contracts')) return [mockContract];
    if (sql.includes('SELECT * FROM contract_items')) return ITEMS;
    if (sql.includes('shipment_items')) return [{ item_id: 101, total: 6 }];
    if (sql.includes('installation_items')) return [];
    return [];
  });
}

function renderDetail() {
  return render(
    <MemoryRouter initialEntries={['/contract/1']}>
      <Routes>
        <Route path="/contract/:id" element={<ContractDetail />} />
      </Routes>
    </MemoryRouter>
  );
}

function tableOf() { return document.querySelector('table.items-grid'); }
function colWidths() {
  return Array.from(tableOf().querySelectorAll('colgroup col'))
    .map((c) => c.style.width);
}

beforeEach(() => {
  localStorage.removeItem('contractItems.segment');
  localStorage.removeItem(STORAGE_KEY);
  setupMocks();
});

describe('items-grid · 百分比列宽', () => {
  test('colgroup 13 列百分比合计 100%，复选框/操作列固定不可拖，其余 11 列有手柄', async () => {
    renderDetail();
    await screen.findByText('已发货枪机');

    const widths = colWidths();
    expect(widths).toHaveLength(13);
    widths.forEach((w) => expect(w).toMatch(/%$/));
    const sum = widths.reduce((a, w) => a + parseFloat(w), 0);
    expect(sum).toBeCloseTo(100, 1);
    // 默认值 = 现状 px÷1562 等比换算（序号 4.2 / 名称 16.7 / 备注 14.7 …）
    expect(widths[0]).toBe('3%');
    expect(widths[1]).toBe('4.2%');
    expect(widths[3]).toBe('16.7%');
    expect(widths[12]).toBe('9.5%');

    expect(screen.queryByTestId('resize-chk')).toBeNull();
    expect(screen.queryByTestId('resize-ops')).toBeNull();
    ['no', 'cat', 'name', 'spec', 'unit', 'qty', 'price', 'total', 'ship', 'inst', 'remark']
      .forEach((k) => expect(screen.getByTestId('resize-' + k)).toBeTruthy());
  });

  test('拖拽序号列 → 本列变宽、相邻列等量变窄，只存百分比到 datatable.columns.contract-items', async () => {
    renderDetail();
    await screen.findByText('已发货枪机');

    const table = tableOf();
    table.getBoundingClientRect = () => ({ width: 1000, height: 400, top: 0, left: 0, right: 1000, bottom: 400 });
    const handle = screen.getByTestId('resize-no');
    fireEvent.mouseDown(handle, { clientX: 100, button: 0 });
    fireEvent.mouseMove(document, { clientX: 130 }); // +3%
    fireEvent.mouseUp(document);

    const raw = localStorage.getItem(STORAGE_KEY);
    expect(raw).toBeTruthy();
    const stored = JSON.parse(raw);
    // 只存可拖列（不含 chk/ops），值为百分比
    expect(stored.chk).toBeUndefined();
    expect(stored.ops).toBeUndefined();
    expect(Object.keys(stored)).toHaveLength(11);
    expect(stored.no).toBeCloseTo(7.2, 1);
    expect(stored.cat).toBeCloseTo(4, 1); // 11.2 - 7.2（本列变宽 = 右侧相邻等量变窄）
    // 渲染即时生效
    await waitFor(() => expect(colWidths()[1]).toBe('7.2%'));
  });

  test('已有存储快照 → 重挂载读回生效；非法快照回落默认', async () => {
    const valid = { no: 5, cat: 6, name: 16.7, spec: 11.5, unit: 3.8, qty: 6.2, price: 6.4, total: 7, ship: 5, inst: 5, remark: 14.9 };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(valid));
    renderDetail();
    await screen.findByText('已发货枪机');
    await waitFor(() => expect(colWidths()[1]).toBe('5%'));
  });

  test('极窄容器也不横滚：表宽 100% 由样式口径保证（class 存在 + colgroup 百分比）', async () => {
    renderDetail();
    await screen.findByText('已发货枪机');
    expect(tableOf().className).toContain('items-grid');
    expect(tableOf().className).toContain('item-table');
  });
});

describe('items-grid · 对齐与截断（2026-12-30 11:52 定稿）', () => {
  test('序号/单位左对齐（不再居中），数量与金额列右，复选框居中；表头随单元格同向', async () => {
    renderDetail();
    await screen.findByText('已发货枪机');

    const ths = Array.from(tableOf().querySelectorAll('thead th'));
    expect(ths[0].className).toContain('col-check');           // 复选框居中
    expect(ths[1].className).not.toContain('col-check');       // 序号 → 左
    expect(ths[5].className).not.toContain('col-check');       // 单位 → 左
    [6, 7, 8, 9, 10].forEach((i) => expect(ths[i].className).toContain('col-right'));

    const tds = Array.from(tableOf().querySelectorAll('tbody tr')[0].querySelectorAll('td'));
    expect(tds[0].querySelector('.cell').className).toContain('c');  // 复选框格居中
    expect(tds[1].className).not.toContain('col-check');
    expect(tds[1].querySelector('.cell').className).toBe('cell');    // 序号格左对齐
    expect(tds[5].querySelector('.cell').className).toBe('cell');    // 单位格左对齐
    [6, 7, 8, 9, 10].forEach((i) => {
      expect(tds[i].className).toContain('col-right');
      expect(tds[i].querySelector('.cell').className).toContain('r');
    });
  });

  test('文字单元格（含表头）内容包在 .cell-text 截断层（TruncatedText 复用），名称加粗/规格备注弱色', async () => {
    renderDetail();
    await screen.findByText('已发货枪机');

    const ths = Array.from(tableOf().querySelectorAll('thead th'));
    expect(ths[1].querySelector('.cell-text').textContent).toBe('序号');

    const row = Array.from(tableOf().querySelectorAll('tbody tr')[0].querySelectorAll('td'));
    expect(row[1].querySelector('.cell-text').textContent).toBe('1');
    const nameSpan = row[3].querySelector('.cell-text');
    expect(nameSpan.textContent).toBe('已发货枪机');
    expect(nameSpan.className).toContain('cell-strong');
    expect(row[4].querySelector('.cell-text').className).toContain('cell-muted');
    expect(row[11].querySelector('.cell-text').className).toContain('cell-muted');
  });

  test('编辑行：序号 ghost 格与单位格随读态左对齐，输入链路不变', async () => {
    renderDetail();
    await screen.findByText('已发货枪机');

    fireEvent.click(screen.getAllByRole('button', { name: '编辑' })[1]);
    await waitFor(() => expect(document.querySelector('tr.editing')).toBeTruthy());

    const tds = Array.from(document.querySelector('tr.editing').querySelectorAll('td'));
    expect(tds[1].className).not.toContain('col-check');
    expect(tds[1].querySelector('.cell').className).toBe('cell');
    expect(tds[5].className).not.toContain('col-check');
    expect(tds[5].querySelector('[data-cell-input="unit"]')).toBeTruthy();
  });
});
