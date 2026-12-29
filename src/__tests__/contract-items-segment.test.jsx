/**
 * @jest-environment jsdom
 *
 * 需求⑥：合同清单「全部 / 未完成」分段
 *  - 分段是导航类 button 分段组（非下拉），不新增页内 combobox
 *  - 「未完成」= 已发 < 合同数量 或 已装 < 合同数量；发完且装完的行不出现
 *  - 未完成段与全部段完全相同的列与表头；序号沿用原始清单序号
 *  - 合同外 / 增补项一并纳入判定；tfoot 汇总只在「全部」段呈现
 *  - 分段选择记忆到 localStorage，重进页面保持
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ContractDetail from '../../renderer/pages/ContractDetail';
import { ITEMS_SEGMENT_STORAGE_KEY } from '../../renderer/utils/viewPreference';

function renderContractDetail(contractId = '1') {
  return render(
    <MemoryRouter initialEntries={[`/contract/${contractId}`]}>
      <Routes>
        <Route path="/contract/:id" element={<ContractDetail />} />
      </Routes>
    </MemoryRouter>
  );
}

const mockContract = { id: 1, name: '分段测试项目', contract_amount: 1000, status: '进行中' };

// A 发完且装完（不进未完成） / B 未发完 / C 发完但未装完
// D 合同外未发（纳入判定） / E 增补发完装完（不进未完成） / F 小数合同量刚发完未装完
const ALL_ITEMS = [
  { id: 1, contract_id: 1, sort_order: 1, category: '监控', name: 'A枪机', spec: 'S1', unit: '台', quantity: 10, unit_price: 100, total_price: 1000, is_supplement: 0, remark: '' },
  { id: 2, contract_id: 1, sort_order: 2, category: '监控', name: 'B支架', spec: 'S2', unit: '个', quantity: 8, unit_price: 10, total_price: 80, is_supplement: 0, remark: '' },
  { id: 3, contract_id: 1, sort_order: 3, category: '线缆', name: 'C光缆', spec: 'S3', unit: '米', quantity: 100, unit_price: 2, total_price: 200, is_supplement: 0, remark: '' },
  { id: 4, contract_id: 1, sort_order: 1, category: '监控', name: 'D合同外设备', spec: 'S4', unit: '台', quantity: 5, unit_price: 50, total_price: 250, is_supplement: 1, remark: '' },
  { id: 5, contract_id: 1, sort_order: 1, category: '线缆', name: 'E增补件', spec: 'S5', unit: '台', quantity: 4, unit_price: 20, total_price: 80, is_supplement: 2, remark: '' },
  { id: 6, contract_id: 1, sort_order: 4, category: '线缆', name: 'F小数线缆', spec: 'S6', unit: '米', quantity: 6.5, unit_price: 3, total_price: 19.5, is_supplement: 0, remark: '' },
];

const SHIPPED = [
  { item_id: 1, total: 10 }, { item_id: 2, total: 5 }, { item_id: 3, total: 100 },
  { item_id: 4, total: 0 }, { item_id: 5, total: 4 }, { item_id: 6, total: 6.5 },
];
const INSTALLED = [
  { item_id: 1, total: 10 }, { item_id: 2, total: 5 }, { item_id: 3, total: 80 },
  { item_id: 5, total: 4 },
];

function setupMocks(items = ALL_ITEMS, shipped = SHIPPED, installed = INSTALLED) {
  window.api.db.query.mockReset();
  window.api.db.run.mockReset();
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('SELECT * FROM contracts')) return [mockContract];
    if (sql.includes('SELECT * FROM contract_items')) return items;
    if (sql.includes('shipment_items')) return shipped;
    if (sql.includes('installation_items')) return installed;
    return [];
  });
  window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 1 });
}

function getHeaders() {
  const table = document.querySelector('.item-table') || document.querySelector('table');
  return Array.from(table.querySelectorAll('thead th')).map(th => th.textContent);
}

beforeEach(() => {
  localStorage.removeItem(ITEMS_SEGMENT_STORAGE_KEY);
});

describe('需求⑥：合同清单「全部 / 未完成」分段', () => {
  test('分段是 button 分段组（非下拉），页内不出现 combobox', async () => {
    setupMocks();
    renderContractDetail();
    await screen.findByText('A枪机');

    const group = screen.getByRole('group', { name: '清单分段' });
    expect(group).toBeInTheDocument();
    const segButtons = group.querySelectorAll('button');
    expect(segButtons.length).toBe(2);
    expect(screen.getByRole('button', { name: /全部/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /未完成/ })).toBeInTheDocument();
    // 「按钮只留文字」明文排除导航类控件：分段保留图标+文字
    expect(segButtons[0].querySelector('svg')).toBeTruthy();
    // 非下拉：不得新增 combobox
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  test('未完成段只显示 已发<合同量 或 已装<合同量 的行；发完且装完不出现；外/补一并判定', async () => {
    setupMocks();
    renderContractDetail();
    await screen.findByText('A枪机');

    fireEvent.click(screen.getByRole('button', { name: /未完成/ }));

    // B 未发完(5<8) / C 未装完(80<100) / D 合同外未发(0<5) / F 小数未装完(0<6.5)
    expect(screen.getByText('B支架')).toBeInTheDocument();
    expect(screen.getByText('C光缆')).toBeInTheDocument();
    expect(screen.getByText('D合同外设备')).toBeInTheDocument();
    expect(screen.getByText('F小数线缆')).toBeInTheDocument();
    // A 发完且装完；E 增补发完装完 → 不出现
    expect(screen.queryByText('A枪机')).toBeNull();
    expect(screen.queryByText('E增补件')).toBeNull();
  });

  test('未完成段与全部段完全相同的列与表头；序号沿用原始清单序号', async () => {
    setupMocks();
    renderContractDetail();
    await screen.findByText('A枪机');

    const allHeaders = getHeaders();
    fireEvent.click(screen.getByRole('button', { name: /未完成/ }));
    await waitFor(() => expect(screen.getByText('B支架')).toBeInTheDocument());
    expect(getHeaders()).toEqual(allHeaders);

    // 原始顺序 A,B,C,D,E,F → B=2 C=3 D=4 F=6（跳过的 A/E 不重新编号）
    const rows = document.querySelectorAll('tbody tr');
    expect(rows.length).toBe(4);
    const seqs = Array.from(rows).map(tr => tr.querySelectorAll('td')[1].textContent.trim());
    expect(seqs).toEqual(['2', '3', '4', '6']);
  });

  test('tfoot 汇总只在「全部」段呈现，未完成段无汇总行', async () => {
    setupMocks();
    renderContractDetail();
    await screen.findByText('A枪机');
    expect(document.querySelector('tfoot')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /未完成/ }));
    await waitFor(() => expect(document.querySelector('tfoot')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: /全部/ }));
    await waitFor(() => expect(document.querySelector('tfoot')).toBeTruthy());
  });

  test('分段选择记忆到 localStorage：重进页面保持「未完成」', async () => {
    setupMocks();
    const { unmount } = renderContractDetail();
    await screen.findByText('A枪机');

    fireEvent.click(screen.getByRole('button', { name: /未完成/ }));
    await waitFor(() => expect(screen.queryByText('A枪机')).toBeNull());
    expect(localStorage.getItem(ITEMS_SEGMENT_STORAGE_KEY)).toBe('pending');

    unmount();
    renderContractDetail();
    await screen.findByText('B支架');
    // 重启后仍是未完成段：发完且装完的 A 不出现，分段按钮高亮在「未完成」
    expect(screen.queryByText('A枪机')).toBeNull();
    const pendingBtn = screen.getByRole('button', { name: /未完成/ });
    expect(pendingBtn).toHaveAttribute('aria-pressed', 'true');
    expect(pendingBtn.className).toContain('active');
  });

  test('localStorage 存了非法值 → 静默回落「全部」', async () => {
    localStorage.setItem(ITEMS_SEGMENT_STORAGE_KEY, 'garbage');
    setupMocks();
    renderContractDetail();
    await screen.findByText('A枪机');
    // A（发完装完）可见 = 处于全部段
    expect(screen.getByText('A枪机')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /全部/ })).toHaveAttribute('aria-pressed', 'true');
  });

  test('全部发完装完时切到未完成段：显示空态文案', async () => {
    const doneItems = [ALL_ITEMS[0]]; // A 发完且装完
    setupMocks(doneItems, [{ item_id: 1, total: 10 }], [{ item_id: 1, total: 10 }]);
    renderContractDetail();
    await screen.findByText('A枪机');

    fireEvent.click(screen.getByRole('button', { name: /未完成/ }));
    expect(await screen.findByText(/全部清单项已发完且已装完/)).toBeInTheDocument();
    expect(screen.getByText(/「未完成」分段下暂无需要跟进的设备/)).toBeInTheDocument();
  });
});
