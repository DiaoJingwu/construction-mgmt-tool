/**
 * @jest-environment jsdom
 *
 * 场景 3.2 + 3.2b：新增清单项（行内录入）- 必填校验 / 边界
 *
 * 定稿口径（需求⑦，弹窗下线）：
 *  - 必填校验发生在点行尾【保存】时：失败 = 工具栏下共用提示条 + 具体格红内描边，行高不跳动
 *  - 仅校验 name.trim()，数量/单价可为 0
 *  - 保存成功触发 INSERT 并自动重算合同金额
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

function gridInput(field) {
  return document.querySelector(`tr.editing [data-cell-input="${field}"]`);
}

async function startNewRow() {
  const addButtons = await screen.findAllByText(/新增清单项/);
  fireEvent.click(addButtons[0]);
  await waitFor(() => expect(gridInput('name')).toBeTruthy());
}

describe('场景 3.2 - 新增清单项必填校验（留空设备名称 → 保存时拦截）', () => {
  beforeEach(setupDefaultMocks);

  test('名称留空点保存：共用提示条 danger + 名称格红描边，不写库、行保持编辑态', async () => {
    renderContractDetail();
    await startNewRow();

    // 保存按钮不因空名称置灰——校验发生在点击时（整行填完点保存才落库）
    const saveBtn = screen.getByRole('button', { name: '保存' });
    expect(saveBtn).not.toBeDisabled();
    fireEvent.click(saveBtn);

    const err = await screen.findByRole('alert');
    expect(err.textContent).toContain('设备名称不能为空');
    // 具体格红内描边
    expect(document.querySelector('tr.editing td.cell-invalid')).toBeTruthy();
    expect(document.querySelector('tr.editing .items-td-name.cell-invalid')).toBeTruthy();
    // 未写库、编辑行不丢
    expect(window.api.db.run.mock.calls.length).toBe(0);
    expect(document.querySelector('tr.editing')).toBeTruthy();
  });

  test('名称为纯空格（trim 后为空）时，保存同样被拦截', async () => {
    renderContractDetail();
    await startNewRow();
    fireEvent.change(gridInput('name'), { target: { value: '   ' } });

    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    const err = await screen.findByRole('alert');
    expect(err.textContent).toContain('设备名称不能为空');
    const insertCalls = window.api.db.run.mock.calls.filter(
      (call) => call[0] && call[0].includes('INSERT INTO contract_items')
    );
    expect(insertCalls.length).toBe(0);
  });

  test('重新输入名称后描边即消（不残留红格）', async () => {
    renderContractDetail();
    await startNewRow();
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await screen.findByRole('alert');
    expect(document.querySelector('tr.editing td.cell-invalid')).toBeTruthy();

    fireEvent.change(gridInput('name'), { target: { value: '补录设备' } });
    expect(document.querySelector('tr.editing td.cell-invalid')).toBeNull();
  });
});

describe('场景 3.2b - 名称非空 + 数量 0 + 单价 0 → 保存成功', () => {
  beforeEach(setupDefaultMocks);

  test('填入「测试件」，数量 0、单价 0 时保存成功', async () => {
    renderContractDetail();
    await startNewRow();

    fireEvent.change(gridInput('name'), { target: { value: '测试件' } });
    // 数量和单价保持为 0（默认值就是 0）
    expect(gridInput('quantity').value).toBe('0');
    expect(gridInput('unit_price').value).toBe('0');

    // 点击保存
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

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
    expect(params[6]).toBe(0);
    expect(params[7]).toBe(0);
    expect(params[8]).toBe(0);

    // 保存后编辑行收起，主视图出现 info 提示（5s 自动收起形态，不阻塞）
    await waitFor(() => expect(document.querySelector('tr.editing')).toBeNull());
    expect(document.querySelector('.alert-block-info')).toBeTruthy();
  });

  test('「取消」按钮可退出行内录入（无残留编辑行）', async () => {
    renderContractDetail();
    await startNewRow();
    expect(gridInput('name')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    await waitFor(() => expect(document.querySelector('tr.editing')).toBeNull());
  });
});
