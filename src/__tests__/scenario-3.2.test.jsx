/**
 * @jest-environment jsdom
 *
 * 场景 3.2 + 3.2b：新增清单项 - 必填校验 / 边界
 *
 * 场景 3.2：留空设备名称 → 保存按钮置灰不可点击
 *   - 仅校验 name.trim()，不校验数量/单价/类别
 *   - 点遮罩可关闭弹窗
 *
 * 场景 3.2b：仅填名称「测试件」，数量 0，单价 0 → 保存按钮可点；保存成功
 *   - 新行 total_price = 0
 *   - 合同金额增加 0
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ContractDetail from '../../renderer/pages/ContractDetail';

function renderContractDetail(contractId = '1') {
  return render(
    <MemoryRouter initialEntries={[`/contract/${contractId}`]}>
      <Routes>
        <Route path="/contract/:id" element={<ContractDetail />} />
      </Routes>
    </MemoryRouter>
  );
}

const mockContract = { id: 1, name: '海怡英济项目', contract_amount: 0, status: '进行中' };
const mockItems = [];

function setupDefaultMocks() {
  window.api.db.query.mockReset();
  window.api.db.run.mockReset();
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('SELECT * FROM contracts')) return [mockContract];
    if (sql.includes('SELECT * FROM contract_items')) return mockItems;
    if (sql.includes('shipment_items')) return [];
    if (sql.includes('installation_items')) return [];
    if (sql.includes('shipments ORDER BY')) return [];
    if (sql.includes('installations ORDER BY')) return [];
    if (sql.includes('outsource_orders')) return [];
    return [];
  });
  // 默认 db.run 返回 lastInsertRowid 让组件可成功保存
  window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 100 });
}

describe('场景 3.2 - 新增清单项必填校验（留空设备名称）', () => {
  beforeEach(setupDefaultMocks);

  test('打开新增清单项弹窗后，名称留空时保存按钮置灰不可点击', async () => {
    renderContractDetail();
    // 点击「新增清单项」打开弹窗
    const addButtons = await screen.findAllByText(/新增清单项/);
    fireEvent.click(addButtons[0]);

    // 弹窗出现：查找"设备名称"label 验证弹窗已开
    const nameLabel = await screen.findByText(/设备名称/);
    expect(nameLabel).toBeInTheDocument();

    // 设备名称输入框留空（默认就是空）
    const nameInput = screen.getByPlaceholderText(/请输入设备名称/);
    expect(nameInput.value).toBe('');

    // 找到保存按钮
    // （按钮换壳成 astryx Button 后，可见文字落在组件内部的文字 span 上，
    //   getByText 取到的是那个 span —— 不是可以 disabled 的按钮元素；
    //   改用 getByRole 按无障碍名取按钮本体，disabled 语义断言完全不变）
    const saveButton = screen.getByRole('button', { name: '保存' });

    // 验证：保存按钮被禁用
    expect(saveButton).toBeDisabled();

    // 模拟点击 disabled 按钮：在 jsdom 中点击 disabled 按钮不会触发 onClick
    // 但保险起见，使用 fireEvent.click 也不应调用 db.run
    fireEvent.click(saveButton);

    // 给一个微任务等待，确认 db.run 未被调用
    await new Promise(r => setTimeout(r, 50));
    // db.run 应该从未被调用过（除了可能的初始化查询，但场景中没有 run）
    const insertCalls = window.api.db.run.mock.calls.filter(
      (call) => call[0] && call[0].includes('INSERT INTO contract_items')
    );
    expect(insertCalls.length).toBe(0);
  });

  test('名称为纯空格（仅 trim 后为空）时，保存按钮仍然置灰', async () => {
    renderContractDetail();
    const addButtons = await screen.findAllByText(/新增清单项/);
    fireEvent.click(addButtons[0]);

    const nameInput = await screen.findByPlaceholderText(/请输入设备名称/);
    // 输入纯空格
    fireEvent.change(nameInput, { target: { value: '   ' } });

    const saveButton = screen.getByRole('button', { name: '保存' });
    // trim 后为空，保存按钮应置灰
    expect(saveButton).toBeDisabled();

    // 尝试点击应该无效
    fireEvent.click(saveButton);
    await new Promise(r => setTimeout(r, 50));
    const insertCalls = window.api.db.run.mock.calls.filter(
      (call) => call[0] && call[0].includes('INSERT INTO contract_items')
    );
    expect(insertCalls.length).toBe(0);
  });

  test('点遮罩不关闭弹窗，只有 ✕ 关闭按钮可关闭', async () => {
    renderContractDetail();
    const addButtons = await screen.findAllByText(/新增清单项/);
    fireEvent.click(addButtons[0]);

    // 弹窗已打开
    await screen.findByPlaceholderText(/请输入设备名称/);
    const modalOverlay = document.querySelector('.modal-overlay');
    expect(modalOverlay).toBeTruthy();

    // 点击遮罩不应关闭弹窗（modal-overlay 上没有 onClick）
    fireEvent.click(modalOverlay);

    await waitFor(() => {
      expect(document.querySelector('.modal-overlay')).not.toBeNull();
    });
    expect(document.querySelector('.modal-content')).not.toBeNull();

    // 只有 ✕ 关闭按钮能关闭弹窗
    fireEvent.click(document.querySelector('.modal-close'));
    await waitFor(() => {
      expect(document.querySelector('.modal-overlay')).toBeNull();
    });
  });
});

describe('场景 3.2b - 名称非空 + 数量 0 + 单价 0 → 保存成功', () => {
  beforeEach(setupDefaultMocks);

  test('填入「测试件」，数量 0、单价 0 时保存按钮可点，保存成功', async () => {
    renderContractDetail();
    const addButtons = await screen.findAllByText(/新增清单项/);
    fireEvent.click(addButtons[0]);

    // 填入设备名称
    const nameInput = await screen.findByPlaceholderText(/请输入设备名称/);
    fireEvent.change(nameInput, { target: { value: '测试件' } });

    // 数量和单价保持为 0（默认值就是 0）
    const numberInputs = document.querySelectorAll('input[type="number"]');
    // numberInputs 包含 [quantity, unit_price, total_price(disabled)]
    expect(numberInputs.length).toBeGreaterThanOrEqual(2);

    // 保存按钮可点（启用）
    const saveButton = screen.getByRole('button', { name: '保存' });
    expect(saveButton).not.toBeDisabled();

    // 点击保存
    fireEvent.click(saveButton);

    // 等待 db.run 被调用（INSERT INTO contract_items）
    await waitFor(() => {
      const insertCalls = window.api.db.run.mock.calls.filter(
        (call) => call[0] && call[0].includes('INSERT INTO contract_items')
      );
      expect(insertCalls.length).toBeGreaterThan(0);
    });

    // 验证 INSERT 参数：第 4 个参数（index 3）是 name，应该等于「测试件」
    const insertCall = window.api.db.run.mock.calls.find(
      (call) => call[0] && call[0].includes('INSERT INTO contract_items')
    );
    expect(insertCall).toBeTruthy();
    const params = insertCall[1];
    // params = [contractId, sort_order, category, name, spec, unit, quantity, unit_price, total_price, is_supplement, remark]
    expect(params[3]).toBe('测试件');
    // quantity = 0
    expect(params[6]).toBe(0);
    // unit_price = 0
    expect(params[7]).toBe(0);
    // total_price = 0
    expect(params[8]).toBe(0);
  });

  test('保存后弹窗关闭', async () => {
    renderContractDetail();
    const addButtons = await screen.findAllByText(/新增清单项/);
    fireEvent.click(addButtons[0]);

    const nameInput = await screen.findByPlaceholderText(/请输入设备名称/);
    fireEvent.change(nameInput, { target: { value: '测试件' } });

    const saveButton = screen.getByText('保存');
    fireEvent.click(saveButton);

    // 等待弹窗关闭
    await waitFor(() => {
      expect(document.querySelector('.modal-overlay')).toBeNull();
    });
  });

  test('「取消」按钮可关闭弹窗', async () => {
    renderContractDetail();
    const addButtons = await screen.findAllByText(/新增清单项/);
    fireEvent.click(addButtons[0]);
    await screen.findByPlaceholderText(/请输入设备名称/);

    fireEvent.click(screen.getByText('取消'));

    await waitFor(() => {
      expect(document.querySelector('.modal-overlay')).toBeNull();
    });
  });
});
