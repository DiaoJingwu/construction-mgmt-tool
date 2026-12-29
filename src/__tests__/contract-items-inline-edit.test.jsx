/**
 * @jest-environment jsdom
 *
 * 需求⑦ 清单项行内录入 · 专项回归
 *  - 编辑互斥：一行编辑中，其他行「编辑」被内联提示挡下；「新增」禁用
 *  - 已发货行：合同数量不可改到小于已发量（保存拦截 + 红格），不小于已发量可保存
 *  - 「取消」还原编辑行草稿，不落库
 *  - 删除入口收进工具栏「批量删除」：勾选→应用内确认（取消不删 / 确认删除+info提示）
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ContractDetail from '../../renderer/pages/ContractDetail';

const mockContract = { id: 1, name: '行内录入测试', contract_amount: 6600, status: '进行中' };

const ITEMS = [
  { id: 101, contract_id: 1, sort_order: 1, category: '监控', name: '已发货枪机', spec: 'G-1', unit: '台', quantity: 10, unit_price: 325, total_price: 3250, is_supplement: 0, remark: '' },
  { id: 102, contract_id: 1, sort_order: 2, category: '监控', name: '未发货支架', spec: 'Z-2', unit: '个', quantity: 10, unit_price: 35, total_price: 350, is_supplement: 0, remark: '' },
  { id: 103, contract_id: 1, sort_order: 3, category: '线缆', name: '未发货光缆', spec: 'D-3', unit: '米', quantity: 1000, unit_price: 2.9, total_price: 2900, is_supplement: 0, remark: '' },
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
  window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 1 });
  window.api.contractItems.bulkDelete.mockClear();
  window.api.contract.recalcAmount.mockClear();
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

function gi(field) {
  return document.querySelector(`tr.editing [data-cell-input="${field}"]`);
}
function editingIdOfRow() {
  const tr = document.querySelector('tr.editing');
  return tr ? tr.getAttribute('data-item-id') : null;
}

beforeEach(() => {
  localStorage.removeItem('contractItems.segment');
  setupMocks();
});

describe('需求⑦ 行内录入 · 编辑互斥与取消还原', () => {
  test('一行编辑中：其他行「编辑」被 danger 提示挡下，编辑目标不变', async () => {
    renderDetail();
    await screen.findByText('已发货枪机');

    fireEvent.click(screen.getAllByRole('button', { name: '编辑' })[1]); // 未发货支架
    await waitFor(() => expect(editingIdOfRow()).toBe('102'));

    fireEvent.click(screen.getAllByRole('button', { name: '编辑' })[0]); // 已发货枪机行
    const err = await screen.findByRole('alert');
    expect(err.textContent).toContain('请先保存或取消当前编辑行');
    expect(editingIdOfRow()).toBe('102');
  });

  test('编辑行点「取消」：草稿丢弃还原，无任何 UPDATE', async () => {
    renderDetail();
    await screen.findByText('未发货支架');

    fireEvent.click(screen.getAllByRole('button', { name: '编辑' })[1]);
    await waitFor(() => expect(gi('name')).toBeTruthy());
    fireEvent.change(gi('name'), { target: { value: '改成别的名字' } });
    fireEvent.change(gi('quantity'), { target: { value: '999' } });

    fireEvent.click(screen.getByRole('button', { name: '取消' }));

    await waitFor(() => expect(document.querySelector('tr.editing')).toBeNull());
    expect(screen.getByText('未发货支架')).toBeInTheDocument();
    const updateCalls = window.api.db.run.mock.calls.filter(
      (c) => String(c[0]).includes('UPDATE contract_items')
    );
    expect(updateCalls.length).toBe(0);
  });
});

describe('需求⑦ 已发货行约束（口径沿用现状）', () => {
  test('已发货行（已发6）合同数量改到 3 → 保存拦截：数量格红描边 + danger 提示，不写库', async () => {
    renderDetail();
    await screen.findByText('已发货枪机');

    fireEvent.click(screen.getAllByRole('button', { name: '编辑' })[0]);
    await waitFor(() => expect(gi('quantity')).toBeTruthy());
    fireEvent.change(gi('quantity'), { target: { value: '3' } });

    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    const err = await screen.findByRole('alert');
    expect(err.textContent).toContain('已有发货记录');
    expect(err.textContent).toContain('不能小于已发数量（6）');
    expect(document.querySelector('tr.editing .items-td-quantity.cell-invalid')).toBeTruthy();
    const updateCalls = window.api.db.run.mock.calls.filter(
      (c) => String(c[0]).includes('UPDATE contract_items')
    );
    expect(updateCalls.length).toBe(0);
  });

  test('已发货行数量保持 ≥ 已发量可正常保存（走 contractItems.update 具名 API）', async () => {
    renderDetail();
    await screen.findByText('已发货枪机');

    fireEvent.click(screen.getAllByRole('button', { name: '编辑' })[0]);
    await waitFor(() => expect(gi('quantity')).toBeTruthy());
    fireEvent.change(gi('quantity'), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => expect(window.api.contractItems.update).toHaveBeenCalled());
    const args = window.api.contractItems.update.mock.calls[0][0];
    expect(args.id).toBe(101);
    expect(args.fields.quantity).toBe(12);
  });

  test('已发货行复选框禁用（删除集合天然过滤）；未发货行可勾', async () => {
    renderDetail();
    await screen.findByText('已发货枪机');
    expect(screen.getByRole('checkbox', { name: '选择清单项 已发货枪机' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: '选择清单项 未发货支架' })).not.toBeDisabled();
  });
});

describe('需求⑦ 批量删除（工具栏唯一删除入口）', () => {
  test('勾选未发货行 → 批量删除弹应用内确认弹窗；点「取消」不删', async () => {
    renderDetail();
    await screen.findByText('未发货支架');

    fireEvent.click(screen.getByRole('checkbox', { name: '选择清单项 未发货支架' }));
    fireEvent.click(screen.getByRole('button', { name: /批量删除/ }));

    const title = await screen.findByText('批量删除清单项');
    expect(title).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    await waitFor(() => expect(screen.queryByText('批量删除清单项')).toBeNull());
    expect(window.api.contractItems.bulkDelete).not.toHaveBeenCalled();
  });

  test('确认后走 bulkDelete（只传可删行）+ 金额重算 + 主视图 info 提示', async () => {
    window.api.contractItems.bulkDelete.mockResolvedValue({ changes: 2 });
    renderDetail();
    await screen.findByText('未发货支架');

    fireEvent.click(screen.getByRole('checkbox', { name: '选择清单项 未发货支架' }));
    fireEvent.click(screen.getByRole('checkbox', { name: '选择清单项 未发货光缆' }));
    fireEvent.click(screen.getByRole('button', { name: /批量删除/ }));
    await screen.findByText('批量删除清单项');

    fireEvent.click(screen.getByRole('button', { name: /^确认删除/ }));

    await waitFor(() => expect(window.api.contractItems.bulkDelete).toHaveBeenCalledWith(
      expect.objectContaining({ ids: [102, 103], contractId: 1 })
    ));
    await waitFor(() => expect(window.api.contract.recalcAmount).toHaveBeenCalled());
    const info = await waitFor(() => document.querySelector('.alert-block-info'));
    expect(info.textContent).toContain('已删除 2 项，合同金额已重新计算');
  });
});
