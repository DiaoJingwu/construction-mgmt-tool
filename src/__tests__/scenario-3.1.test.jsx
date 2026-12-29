/**
 * @jest-environment jsdom
 *
 * 场景 3.1：进入合同清单 Tab
 * 前置条件：合同无清单项
 * 操作：进入 #/contract/<id>，默认显示「合同清单」Tab
 * 预期结果：显示空状态「暂无清单项，点击导入或手动添加」
 * 成功判据（需求⑦ 行内录入口径，2026-12-29 定稿，弹窗形态已下线）：
 *  - 空状态可见
 *  - 点「新增清单项」在表尾出可编辑行（不再开弹窗）
 *  - 录入中途「取消」= 放弃草稿，不落库
 *  - 编辑期间「新增」禁用（同一动作单入口）
 */
import React from 'react';
import ModuleNav from '../../jest-module-nav';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ContractDetail from '../../renderer/pages/ContractDetail';

function renderContractDetail(contractId = '1') {
  return render(
    <MemoryRouter initialEntries={[`/contract/${contractId}`]}>
      <ModuleNav />
      <Routes>
        <Route path="/contract/:id" element={<ContractDetail />} />
      </Routes>
    </MemoryRouter>
  );
}

const mockContract = { id: 1, name: '空合同测试项目', contract_amount: 0, status: '进行中' };

function setupEmptyItemsMock() {
  window.api.db.query.mockReset();
  window.api.db.run.mockReset();
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('SELECT * FROM contracts')) return [mockContract];
    if (sql.includes('SELECT * FROM contract_items')) return [];
    if (sql.includes('shipment_items')) return [];
    if (sql.includes('installation_items')) return [];
    return [];
  });
  window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 1 });
}

/** 行内编辑行的格输入框（全局只允许一行处于编辑态）。 */
function gridInput(field) {
  return document.querySelector(`tr.editing [data-cell-input="${field}"]`);
}

describe('场景 3.1 - 进入合同清单 Tab（空合同）', () => {
  beforeEach(setupEmptyItemsMock);

  test('默认进入页面显示「合同清单」Tab（active），其他 Tab 可见但未激活', async () => {
    renderContractDetail();

    // 等待合同名加载
    expect(await screen.findByText('新增清单项')).toBeInTheDocument();

    // 「合同清单」Tab 应可见
    const itemsTab = screen.getByText('合同清单');
    expect(itemsTab).toBeInTheDocument();
    expect(itemsTab).toHaveClass('active');

    // 其他 Tab 也应可见
    expect(screen.getByText('发货记录')).toBeInTheDocument();
    expect(screen.getByText('安装记录')).toBeInTheDocument();
    expect(screen.getByText('外协记录')).toBeInTheDocument();
    expect(screen.getByText('发货报表')).toBeInTheDocument();
    expect(screen.getByText('安装报表')).toBeInTheDocument();
  });

  test('空合同显示空状态文案「暂无清单项，点击导入或手动添加」', async () => {
    renderContractDetail();

    const emptyMsg = await screen.findByText(/暂无清单项.*点击导入或手动添加/);
    expect(emptyMsg).toBeInTheDocument();

    // 验证空状态容器使用 .empty-state class
    const emptyContainer = emptyMsg.closest('.empty-state');
    expect(emptyContainer).not.toBeNull();

    // 空状态下不应渲染清单 table
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  test('点「新增清单项」在表尾开行内可编辑行（不开弹窗）：逐格输入 + 行尾保存/取消', async () => {
    renderContractDetail();
    await screen.findByText(/暂无清单项/);

    fireEvent.click(screen.getByRole('button', { name: '新增清单项' }));

    // 行内形态：出现编辑行 + 各格输入框（数据键定位），全程不产生弹窗
    await waitFor(() => expect(document.querySelector('tr.editing')).not.toBeNull());
    expect(document.querySelector('.modal-overlay')).toBeNull();
    expect(gridInput('name')).toBeTruthy();
    expect(gridInput('category')).toBeTruthy();
    expect(gridInput('spec')).toBeTruthy();
    expect(gridInput('unit')).toBeTruthy();
    expect(gridInput('quantity')).toBeTruthy();
    expect(gridInput('unit_price')).toBeTruthy();
    expect(gridInput('remark')).toBeTruthy();

    // 行尾操作只有「保存」「取消」两个动作
    expect(screen.getByRole('button', { name: '保存' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '取消' })).toBeInTheDocument();

    // 总价格灰底只读（非输入框），随数量×单价显示 0
    expect(document.querySelector('tr.editing .ro-total')).toBeTruthy();

    // 标记类型收进序号格 ghost 按钮（非原生 select / 非 combobox）
    expect(screen.getByRole('button', { name: '标记类型' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(document.querySelector('tr.editing select')).toBeNull();
  });

  test('录入中途点「取消」：草稿丢弃、不落库', async () => {
    renderContractDetail();
    await screen.findByText(/暂无清单项/);
    fireEvent.click(screen.getByRole('button', { name: '新增清单项' }));

    await waitFor(() => expect(gridInput('name')).toBeTruthy());
    fireEvent.change(gridInput('name'), { target: { value: '临时输入未保存' } });
    expect(gridInput('name').value).toBe('临时输入未保存');

    fireEvent.click(screen.getByRole('button', { name: '取消' }));

    // 编辑行消失，回到空态
    await waitFor(() => expect(document.querySelector('tr.editing')).toBeNull());
    expect(screen.getByText(/暂无清单项/)).toBeInTheDocument();

    // 未发生任何写库
    const runCalls = window.api.db.run.mock.calls;
    runCalls.forEach(([sql]) => {
      expect(sql).not.toMatch(/INSERT INTO contract_items/i);
      expect(sql).not.toMatch(/UPDATE contract_items/i);
    });
  });

  test('编辑期间「新增」禁用（同一动作单入口）', async () => {
    renderContractDetail();
    await screen.findByText(/暂无清单项/);
    fireEvent.click(screen.getByRole('button', { name: '新增清单项' }));
    await waitFor(() => expect(gridInput('name')).toBeTruthy());

    expect(screen.getByRole('button', { name: '新增清单项' })).toBeDisabled();
  });

  test('失焦不保存：Tab/Enter 逐格前进只改焦点，不落库', async () => {
    renderContractDetail();
    await screen.findByText(/暂无清单项/);
    fireEvent.click(screen.getByRole('button', { name: '新增清单项' }));
    await waitFor(() => expect(gridInput('name')).toBeTruthy());

    fireEvent.change(gridInput('name'), { target: { value: '键盘走格' } });
    // Enter = 下一格（不提交）
    fireEvent.keyDown(gridInput('name'), { key: 'Enter' });
    expect(gridInput('spec')).toBe(document.activeElement);
    // 再 Enter 到下一格
    fireEvent.keyDown(gridInput('spec'), { key: 'Enter' });
    expect(gridInput('unit')).toBe(document.activeElement);
    // 编辑行仍在，未保存
    expect(document.querySelector('tr.editing')).toBeTruthy();
    expect(window.api.db.run.mock.calls.length).toBe(0);
  });
});
