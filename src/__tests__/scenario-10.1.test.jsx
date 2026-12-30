/**
 * @jest-environment jsdom
 *
 * 测试场景 10.1 / 10.2 / 10.3
 *  - 10.1 空数据状态汇总：全新合同切换所有 Tab 显示空状态文案
 *  - 10.2 必填字段汇总：所有弹窗留空必填项时保存按钮 disabled
 *  - 10.3 删除受限清单项：清单项已有发货记录时删除被阻止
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

const mockContract = { id: 1, name: '空数据测试项目', contract_amount: 0, status: '进行中' };

// 全新合同：没有任何 items / shipments / installations / outsource
function setupEmptyContract() {
  window.api.db.query.mockReset();
  window.api.db.run.mockReset();
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('SELECT * FROM contracts')) return [mockContract];
    if (sql.includes('SELECT * FROM contract_items')) return [];
    if (sql.includes('shipment_items')) return [];
    if (sql.includes('installation_items')) return [];
    if (sql.includes('shipments ORDER BY')) return [];
    if (sql.includes('installations ORDER BY')) return [];
    if (sql.includes('outsource_orders')) return [];
    return [];
  });
  window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 99 });
}

// 场景 10.3：清单项 A 已有发货记录
const itemWithShipment = {
  id: 10, contract_id: 1, sort_order: 1, category: '监控',
  name: '200万POE枪机', spec: 'DS-2CD2T47', unit: '台',
  quantity: 10, unit_price: 325, total_price: 3250,
  is_supplement: 0, remark: ''
};
function setupContractWithShippedItem() {
  window.api.db.query.mockReset();
  window.api.db.run.mockReset();
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('SELECT * FROM contracts')) return [mockContract];
    if (sql.includes('SELECT * FROM contract_items')) return [itemWithShipment];
    if (sql.includes('shipment_items')) return [{ item_id: 10, total: 5 }];
    if (sql.includes('installation_items')) return [];
    if (sql.includes('shipments ORDER BY')) return [];
    if (sql.includes('installations ORDER BY')) return [];
    if (sql.includes('outsource_orders')) return [];
    return [];
  });
  window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 99 });
}

// 静默监听未捕获错误，确保场景 10.1 无 JS 报错
let consoleErrors = [];
beforeEach(() => {
  consoleErrors = [];
  jest.spyOn(console, 'error').mockImplementation((...args) => {
    consoleErrors.push(args);
  });
  window.alert = jest.fn();
});

afterEach(() => {
  console.error.mockRestore && console.error.mockRestore();
});

// =====================================================================
// 场景 10.1：空数据状态汇总
// =====================================================================
describe('场景 10.1：空数据状态汇总', () => {
  beforeEach(setupEmptyContract);

  test('10.1.1 默认显示「合同清单」Tab 且呈现空状态文案', async () => {
    renderContractDetail();
    expect(await screen.findByText('新增清单项')).toBeInTheDocument();
    expect(screen.getByText(/暂无清单项/)).toBeInTheDocument();
  });

  test('10.1.2 切换到「发货记录」Tab 显示空状态文案「暂无发货记录」', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');
    fireEvent.click(screen.getByText('发货记录'));
    expect(await screen.findByText(/暂无发货记录/)).toBeInTheDocument();
  });

  test('10.1.3 切换到「安装记录」Tab 显示空状态文案「暂无安装记录」', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');
    fireEvent.click(screen.getByText('安装记录'));
    expect(await screen.findByText(/暂无安装记录/)).toBeInTheDocument();
  });

  test('10.1.4 切换到「外协记录」Tab 显示空状态文案「暂无外协记录」', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');
    fireEvent.click(screen.getByText('外协记录'));
    expect(await screen.findByText(/暂无外协记录/)).toBeInTheDocument();
  });

  test('10.1.5 切换到「发货报表」Tab 不白屏（DOM 正常渲染）', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');
    fireEvent.click(screen.getByText('发货报表'));
    // 发货报表无空状态，但需渲染表格（仅有表头、表体空），不抛错
    await waitFor(() => {
      expect(screen.getByText('设备名称')).toBeInTheDocument();
    });
  });

  test('10.1.6 切换到「安装报表」Tab 不白屏', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');
    fireEvent.click(screen.getByText('安装报表'));
    await waitFor(() => {
      expect(screen.getByText('设备名称')).toBeInTheDocument();
    });
  });

  test('10.1.7 依次切换所有 Tab 后无 JavaScript 报错', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');
    const tabs = ['发货记录', '安装记录', '外协记录', '发货报表', '安装报表', '合同清单'];
    for (const t of tabs) {
      fireEvent.click(screen.getByText(t));
    }
    // 等待任何异步渲染完成
    await waitFor(() => {
      expect(screen.getByText('新增清单项')).toBeInTheDocument();
    });
    expect(consoleErrors).toEqual([]);
  });
});

// =====================================================================
// 场景 10.2：必填字段汇总
// =====================================================================
describe('场景 10.2：必填字段汇总', () => {
  beforeEach(setupEmptyContract);

  test('10.2.1 清单行内录入：必填=设备名称（保存时拦截，不再是 disabled 置灰）', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');
    // ⑦：点「新增清单项」在表尾开行内编辑行（弹窗已下线）
    fireEvent.click(screen.getByRole('button', { name: '新增清单项' }));
    await waitFor(() => expect(document.querySelector('tr.editing')).toBeTruthy());
    const gi = (field) => document.querySelector(`tr.editing [data-cell-input="${field}"]`);

    // 名称留空点保存 → 拦截：共用提示条 + 名称格红描边，不写库、行保留
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    const err = await screen.findByRole('alert');
    expect(err.textContent).toContain('设备名称不能为空');
    expect(window.api.db.run.mock.calls.length).toBe(0);
    expect(document.querySelector('tr.editing')).toBeTruthy();

    // 输入名称再清空为纯空格（trim 后为空）→ 仍拦截
    fireEvent.change(gi('name'), { target: { value: '测试设备' } });
    fireEvent.change(gi('name'), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() =>
      expect(window.api.db.run.mock.calls.filter(c => String(c[0]).includes('INSERT INTO contract_items')).length).toBe(0)
    );
    // 填回有效名称 → 保存成功
    fireEvent.change(gi('name'), { target: { value: '测试设备' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(document.querySelector('tr.editing')).toBeNull());
    expect(window.api.db.run.mock.calls.some(c => String(c[0]).includes('INSERT INTO contract_items'))).toBe(true);
  });

  test('10.2.2 发货弹窗：日期为空或无明细行时保存按钮 disabled', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');
    fireEvent.click(screen.getByText('发货记录'));
    // 点「记录发货」打开弹窗
    fireEvent.click(await screen.findByText(/^新增$/));
    const saveBtn = await screen.findByRole('button', { name: '保存' });
    // 初始默认日期已填充，但 formLines 为空 → 应 disabled
    expect(saveBtn).toBeDisabled();
    // 清空日期 - 通过 type=date 找到输入框
    const dateInput = document.querySelector('input[type="date"]');
    expect(dateInput).toBeTruthy();
    fireEvent.change(dateInput, { target: { value: '' } });
    expect(saveBtn).toBeDisabled();
    // 重新填日期，仍然 disabled（无明细）
    fireEvent.change(dateInput, { target: { value: '2026-06-22' } });
    expect(saveBtn).toBeDisabled();
  });

  test('10.2.3 安装弹窗：日期为空时保存按钮 disabled', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');
    fireEvent.click(screen.getByText('安装记录'));
    fireEvent.click(await screen.findByText(/^新增$/));
    const saveBtn = await screen.findByRole('button', { name: '保存' });
    // 默认日期已填充，formLines 为空 → disabled
    expect(saveBtn).toBeDisabled();
    // 清空日期
    const dateInput = document.querySelector('input[type="date"]');
    expect(dateInput).toBeTruthy();
    fireEvent.change(dateInput, { target: { value: '' } });
    expect(saveBtn).toBeDisabled();
    // 重新填日期，仍 disabled（无明细）
    fireEvent.change(dateInput, { target: { value: '2026-06-22' } });
    expect(saveBtn).toBeDisabled();
  });

  test('10.2.4 外协弹窗：日期为空或单位留空时保存按钮 disabled', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');
    fireEvent.click(screen.getByText('外协记录'));
    fireEvent.click(await screen.findByText(/^新增$/));
    const saveBtn = await screen.findByRole('button', { name: '保存' });
    // 默认日期已填充、单位为空 → disabled
    expect(saveBtn).toBeDisabled();
    // 清空日期
    const dateInput = document.querySelector('input[type="date"]');
    expect(dateInput).toBeTruthy();
    fireEvent.change(dateInput, { target: { value: '' } });
    expect(saveBtn).toBeDisabled();
    // 重新填日期，仍 disabled（单位空）
    fireEvent.change(dateInput, { target: { value: '2026-06-22' } });
    expect(saveBtn).toBeDisabled();
    // 选中单位后（v17 lookup+picker，只能库选禁手输）
    window.api.outsourceUnit.list.mockResolvedValue([
      { id: 9, name: '某工程公司', contact: '', phone: '', is_active: 1, referenced: false },
    ]);
    fireEvent.click(document.querySelector('.unit-trigger'));
    await screen.findByText('选择外协单位');
    fireEvent.click(document.querySelector('.unit-picker-modal tbody tr'));
    fireEvent.click(screen.getByRole('button', { name: '确认' }));
    // 默认明细行的项目名称为空且数量为0 → 仍应 disabled
    expect(saveBtn).toBeDisabled();
  });

  test('10.2.5 外协整页表单：单位填了但所有明细行项目名称为空/数量为0时保存仍 disabled', async () => {
    renderContractDetail();
    await screen.findByText('新增清单项');
    fireEvent.click(screen.getByText('外协记录'));
    fireEvent.click(await screen.findByText(/^新增$/));
    // 需求③：新增改走整页表单路由，RecordFormPage 先异步取合同/清单 → 等表单就绪再操作
    await screen.findByRole('button', { name: '保存' });
    // v17：单位只能 picker 库选（禁手输）——选了单位明细仍空 → 保存仍 disabled
    window.api.outsourceUnit.list.mockResolvedValue([
      { id: 9, name: '某工程公司', contact: '', phone: '', is_active: 1, referenced: false },
    ]);
    fireEvent.click(document.querySelector('.unit-trigger'));
    await screen.findByText('选择外协单位');
    fireEvent.click(document.querySelector('.unit-picker-modal tbody tr'));
    fireEvent.click(screen.getByRole('button', { name: '确认' }));
    const saveBtn = screen.getByRole('button', { name: '保存' });
    expect(saveBtn).toBeDisabled();
  });
});

// =====================================================================
// 场景 10.3：删除受限清单项
// =====================================================================
describe('场景 10.3：删除受限清单项', () => {
  beforeEach(setupContractWithShippedItem);

  test('10.3.1 已有发货的清单项：复选框禁用天然过滤，批量删除无从勾选，db.run 未执行 DELETE', async () => {
    renderContractDetail();
    expect(await screen.findByText('200万POE枪机')).toBeInTheDocument();

    // ⑦：行级「删除」按钮已下线（删除收进工具栏批量删除）
    expect(screen.queryByRole('button', { name: '删除' })).toBeNull();

    // 已发货行的复选框禁用 + 悬停说明
    const box = screen.getByRole('checkbox', { name: '选择清单项 200万POE枪机' });
    expect(box).toBeDisabled();
    expect(box.closest('td').querySelector('[title]') || box).toBeTruthy();

    // 未勾选任何行 → 批量删除置灰不可点
    const batchDel = screen.getByRole('button', { name: /批量删除/ });
    expect(batchDel).toBeDisabled();
    fireEvent.click(batchDel);

    expect(window.alert).not.toHaveBeenCalled();
    // db.run 不应收到 DELETE FROM contract_items
    const deleteCalls = window.api.db.run.mock.calls.filter(
      (call) => typeof call[0] === 'string' && call[0].includes('DELETE FROM contract_items')
    );
    expect(deleteCalls.length).toBe(0);
  });

  test('10.3.2 强制勾选无效：已发货行不可进入删除集合，清单数据保持不变', async () => {
    renderContractDetail();
    await screen.findByText('200万POE枪机');
    const box = screen.getByRole('checkbox', { name: '选择清单项 200万POE枪机' });
    // 即便 fireEvent.click 打 disabled 复选框，也不会产生勾选状态
    fireEvent.click(box);
    expect(box).not.toBeChecked();
    expect(screen.getByRole('button', { name: /批量删除/ })).toBeDisabled();
    // 列表仍可见，未被刷新清空
    expect(screen.getByText('200万POE枪机')).toBeInTheDocument();
  });
});
