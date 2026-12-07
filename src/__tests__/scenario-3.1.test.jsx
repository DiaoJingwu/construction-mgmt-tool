/**
 * @jest-environment jsdom
 *
 * 场景 3.1：进入合同清单 Tab
 * 前置条件：合同无清单项
 * 操作：进入 #/contract/<id>，默认显示「合同清单」Tab
 * 预期结果：显示空状态「暂无清单项，点击导入Excel或手动添加」
 * 成功判据：
 *  - 空状态可见
 *  - 点「新增清单项」打开弹窗
 *  - 点弹窗遮罩不关闭弹窗（仅 ✕ 关闭按钮可关闭）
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

  test('空合同显示空状态文案「暂无清单项，点击导入Excel或手动添加」', async () => {
    renderContractDetail();

    const emptyMsg = await screen.findByText(/暂无清单项.*点击导入Excel或手动添加/);
    expect(emptyMsg).toBeInTheDocument();

    // 验证空状态容器使用 .empty-state class
    const emptyContainer = emptyMsg.closest('.empty-state');
    expect(emptyContainer).not.toBeNull();

    // 空状态下不应渲染清单 table
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  test('点击「新增清单项」按钮打开弹窗（弹窗内容可见，含保存/取消按钮）', async () => {
    renderContractDetail();
    await screen.findByText(/暂无清单项/);

    // 点击工具栏的「新增清单项」按钮（toolbar 中的）
    const addBtn = screen.getByRole('button', { name: '新增清单项' });
    fireEvent.click(addBtn);

    // 弹窗中应出现 modal-content / 设备名称输入 / 保存按钮
    await waitFor(() => {
      expect(document.querySelector('.modal-overlay')).not.toBeNull();
      expect(document.querySelector('.modal-content')).not.toBeNull();
    });

    // 设备名称输入框出现
    expect(screen.getByPlaceholderText(/请输入设备名称/)).toBeInTheDocument();

    // 保存/取消按钮可见
    expect(screen.getByRole('button', { name: '保存' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '取消' })).toBeInTheDocument();

    // 保存按钮初始应为 disabled（因为名称为空）
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();

    // 关闭按钮 ✕ 可见
    expect(screen.getByRole('button', { name: '✕' })).toBeInTheDocument();
  });

  test('点击弹窗遮罩不关闭弹窗，未保存的数据保留', async () => {
    renderContractDetail();
    await screen.findByText(/暂无清单项/);

    // 打开弹窗
    const addBtn = screen.getByRole('button', { name: '新增清单项' });
    fireEvent.click(addBtn);

    const nameInput = await screen.findByPlaceholderText(/请输入设备名称/);

    // 在弹窗中输入设备名称（模拟用户输入了数据但未保存）
    fireEvent.change(nameInput, { target: { value: '临时输入未保存' } });
    expect(nameInput.value).toBe('临时输入未保存');

    // 保存按钮应变为可点击（name 非空）
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '保存' })).not.toBeDisabled();
    });

    // 点击遮罩：不应关闭弹窗
    const overlay = document.querySelector('.modal-overlay');
    expect(overlay).not.toBeNull();
    fireEvent.click(overlay);

    // 弹窗应仍然保留
    await waitFor(() => {
      expect(document.querySelector('.modal-overlay')).not.toBeNull();
    });
    expect(document.querySelector('.modal-content')).not.toBeNull();

    // 输入内容仍在（未被丢弃）
    expect(screen.getByPlaceholderText(/请输入设备名称/).value).toBe('临时输入未保存');

    // 数据库不应被写入任何 INSERT/UPDATE
    const runCalls = window.api.db.run.mock.calls;
    runCalls.forEach(([sql]) => {
      expect(sql).not.toMatch(/INSERT INTO contract_items/i);
      expect(sql).not.toMatch(/UPDATE contract_items/i);
    });
  });

  test('点击 ✕ 关闭弹窗，未保存的数据被丢弃', async () => {
    renderContractDetail();
    await screen.findByText(/暂无清单项/);

    // 打开弹窗
    const addBtn = screen.getByRole('button', { name: '新增清单项' });
    fireEvent.click(addBtn);

    const nameInput = await screen.findByPlaceholderText(/请输入设备名称/);

    // 在弹窗中输入设备名称（模拟用户输入了数据但未保存）
    fireEvent.change(nameInput, { target: { value: '临时输入未保存' } });
    expect(nameInput.value).toBe('临时输入未保存');

    // 保存按钮应变为可点击（name 非空）
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '保存' })).not.toBeDisabled();
    });

    // 点击右上角 ✕ 关闭弹窗
    fireEvent.click(screen.getByRole('button', { name: '✕' }));

    // 弹窗应被移除
    await waitFor(() => {
      expect(document.querySelector('.modal-overlay')).toBeNull();
    });
    expect(document.querySelector('.modal-content')).toBeNull();

    // 数据库不应被写入任何 INSERT/UPDATE
    const runCalls = window.api.db.run.mock.calls;
    runCalls.forEach(([sql]) => {
      expect(sql).not.toMatch(/INSERT INTO contract_items/i);
      expect(sql).not.toMatch(/UPDATE contract_items/i);
    });

    // 再次打开弹窗，名称输入框应为空（数据被丢弃）
    const addBtn2 = screen.getByRole('button', { name: '新增清单项' });
    fireEvent.click(addBtn2);
    const nameInputAgain = await screen.findByPlaceholderText(/请输入设备名称/);
    expect(nameInputAgain.value).toBe('');
    // 保存按钮再次处于 disabled 状态
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
  });

  test('点击弹窗内容（modal-content）不会关闭弹窗（stopPropagation）', async () => {
    renderContractDetail();
    await screen.findByText(/暂无清单项/);

    fireEvent.click(screen.getByRole('button', { name: '新增清单项' }));

    await waitFor(() => {
      expect(document.querySelector('.modal-content')).not.toBeNull();
    });

    // 点击 modal-content 内部不应关闭弹窗
    const modalContent = document.querySelector('.modal-content');
    fireEvent.click(modalContent);

    // 弹窗仍存在
    expect(document.querySelector('.modal-overlay')).not.toBeNull();
    expect(document.querySelector('.modal-content')).not.toBeNull();
  });

  test('点击 ✕ 关闭按钮也可关闭弹窗', async () => {
    renderContractDetail();
    await screen.findByText(/暂无清单项/);

    fireEvent.click(screen.getByRole('button', { name: '新增清单项' }));

    await waitFor(() => {
      expect(document.querySelector('.modal-overlay')).not.toBeNull();
    });

    fireEvent.click(screen.getByRole('button', { name: '✕' }));

    await waitFor(() => {
      expect(document.querySelector('.modal-overlay')).toBeNull();
    });
  });
});
