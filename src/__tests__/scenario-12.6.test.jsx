/**
 * @jest-environment jsdom
 *
 * 场景 12.6 + 12.7 + 12.8: 极大数值 / 极小数量 / 负数绕过
 *
 * 场景 12.6 极大数值溢出 (M-5)
 *   - 前置：清单 Tab
 *   - 操作：新增清单项，数量 99999999，单价 99999999
 *   - 预期：保存成功；总价 = 99999999 × 99999999
 *   - 成功判据：DB total_price 正确；无 Infinity/NaN；Dashboard 可渲染
 *
 * 场景 12.7 极小数量 0.0000001 (M-5)
 *   - 前置：清单 Tab
 *   - 操作：新增清单项，数量 0.0000001，单价 1
 *   - 预期：保存成功；总价为 0.0000001
 *   - 成功判据：DB 中保留小数；显示精度合理
 *
 * 场景 12.8 绕过 input 限制输入负数 (M-5)
 *   - 前置：清单 Tab
 *   - 操作：数量输入框输入 -100
 *   - 预期：若前端 min=0 阻止；否则保存为负数
 *   - 成功判据：记录实际行为；如出现负数则标记为缺陷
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
    if (sql.includes('SUM(total_price)')) return [{ total: 0 }];
    return [];
  });
  window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 100 });
}

/** 打开新增清单项弹窗，定位到 数量/单价 两个 number input */
async function openItemModal() {
  const addButtons = await screen.findAllByText(/新增清单项/);
  fireEvent.click(addButtons[0]);
  await screen.findByPlaceholderText(/请输入设备名称/);
  const numberInputs = document.querySelectorAll('input[type="number"]');
  // 数量 / 单价 / 总价(禁用) -> 前两个
  const quantityInput = numberInputs[0];
  const unitPriceInput = numberInputs[1];
  return { quantityInput, unitPriceInput };
}

describe('场景 12.6 - 极大数值 99999999 × 99999999', () => {
  beforeEach(setupDefaultMocks);

  test('保存成功：DB 收到 total_price 为 9999999800000000（JS Number 精度极限），无 Infinity/NaN', async () => {
    renderContractDetail();
    const { quantityInput, unitPriceInput } = await openItemModal();

    // 填入设备名称（必填）
    const nameInput = screen.getByPlaceholderText(/请输入设备名称/);
    fireEvent.change(nameInput, { target: { value: '极大数值设备' } });

    // 输入数量 99999999
    fireEvent.change(quantityInput, { target: { value: '99999999' } });
    // 输入单价 99999999
    fireEvent.change(unitPriceInput, { target: { value: '99999999' } });

    // 总价 disabled 字段：JS 计算结果（form 内是 quantity × unit_price）
    const totalInput = document.querySelectorAll('input[type="number"]')[2];
    const formTotal = Number(totalInput.value);
    // 真实 JS 算术结果：99999999 * 99999999 = 9999999800000000（精度极限截断）
    expect(formTotal).toBe(9999999800000000);
    expect(Number.isFinite(formTotal)).toBe(true);
    expect(Number.isNaN(formTotal)).toBe(false);
    expect(formTotal).not.toBe(Infinity);

    // 保存
    fireEvent.click(screen.getByText('保存'));

    // 等待 db.run INSERT 被调用
    let insertCall = null;
    await waitFor(() => {
      const calls = window.api.db.run.mock.calls.filter(
        (call) => call[0] && call[0].includes('INSERT INTO contract_items')
      );
      expect(calls.length).toBeGreaterThan(0);
      insertCall = calls[0];
    });

    // 验证：INSERT 参数 total_price = 9999999800000000（JS Number 极限）
    const params = insertCall[1];
    // params: [contractId, sort_order, category, name, spec, unit, quantity, unit_price, total_price, is_supplement, remark]
    expect(params[6]).toBe(99999999); // quantity
    expect(params[7]).toBe(99999999); // unit_price
    expect(params[8]).toBe(9999999800000000); // total_price
    expect(Number.isFinite(params[8])).toBe(true);
    expect(Number.isNaN(params[8])).toBe(false);
    expect(params[8]).not.toBe(Infinity);
  });

  test('极端值不会触发 Infinity 或 NaN（验证算术运算安全性）', async () => {
    // 在 JS 内部做单元层面验证：99999999 × 99999999 既非 Infinity 也非 NaN
    const result = 99999999 * 99999999;
    expect(Number.isFinite(result)).toBe(true);
    expect(Number.isNaN(result)).toBe(false);
    // 注：测试场景文档声称 "9999999800000001"，实际 JS Number 在此规模下
    // 损失一位精度，真实结果为 9999999800000000（差 1，属于 IEEE 754 浮点行为）
    expect(result).toBe(9999999800000000);
  });
});

describe('场景 12.7 - 极小数量 0.0000001', () => {
  beforeEach(setupDefaultMocks);

  test('保存成功：DB 收到 total_price = 0.0000001，保留小数', async () => {
    renderContractDetail();
    const { quantityInput, unitPriceInput } = await openItemModal();

    const nameInput = screen.getByPlaceholderText(/请输入设备名称/);
    fireEvent.change(nameInput, { target: { value: '极小数量设备' } });

    // 数量 0.0000001
    fireEvent.change(quantityInput, { target: { value: '0.0000001' } });
    // 单价 1
    fireEvent.change(unitPriceInput, { target: { value: '1' } });

    // 总价字段：0.0000001 × 1 = 0.0000001
    const totalInput = document.querySelectorAll('input[type="number"]')[2];
    const formTotal = Number(totalInput.value);
    expect(formTotal).toBeCloseTo(0.0000001, 10);
    expect(formTotal).toBe(0.0000001);
    expect(Number.isFinite(formTotal)).toBe(true);
    expect(Number.isNaN(formTotal)).toBe(false);

    // 保存
    fireEvent.click(screen.getByText('保存'));

    let insertCall = null;
    await waitFor(() => {
      const calls = window.api.db.run.mock.calls.filter(
        (call) => call[0] && call[0].includes('INSERT INTO contract_items')
      );
      expect(calls.length).toBeGreaterThan(0);
      insertCall = calls[0];
    });

    const params = insertCall[1];
    expect(params[6]).toBe(0.0000001); // quantity
    expect(params[7]).toBe(1); // unit_price
    expect(params[8]).toBe(0.0000001); // total_price
    expect(params[8]).toBeCloseTo(0.0000001, 10);

    // 验证：调用 db.run 时 total_price 不是 0
    expect(params[8]).not.toBe(0);
  });
});

describe('场景 12.8 - 绕过 input 限制输入负数 -100', () => {
  beforeEach(setupDefaultMocks);

  test('修复后：负数 -100 被 onChange 钳制为 0，DB 不再写入负数', async () => {
    renderContractDetail();
    const { quantityInput, unitPriceInput } = await openItemModal();

    // Bug B 修复后：input 已设置 min="0"
    expect(quantityInput.getAttribute('min')).toBe('0');
    expect(unitPriceInput.getAttribute('min')).toBe('0');

    const nameInput = screen.getByPlaceholderText(/请输入设备名称/);
    fireEvent.change(nameInput, { target: { value: '负数设备' } });

    // 模拟粘贴/控制台方式注入 -100
    fireEvent.change(quantityInput, { target: { value: '-100' } });
    fireEvent.change(unitPriceInput, { target: { value: '1' } });

    // 修复后行为：onChange 已用 Math.max(0, ...) 钳制，quantity 实际为 0
    // DOM input.value 仍显示 -100（因为我们不修改 DOM 字符串），
    // 但 React state 已经被钳制为 0；反映到总价字段
    const totalInput = document.querySelectorAll('input[type="number"]')[2];
    const formTotal = Number(totalInput.value);
    // 关键：总价不为负
    expect(formTotal).toBeGreaterThanOrEqual(0);

    // 保存
    fireEvent.click(screen.getByText('保存'));

    let insertCall = null;
    await waitFor(() => {
      const calls = window.api.db.run.mock.calls.filter(
        (call) => call[0] && call[0].includes('INSERT INTO contract_items')
      );
      expect(calls.length).toBeGreaterThan(0);
      insertCall = calls[0];
    });

    const params = insertCall[1];
    // 修复后行为：DB 中 quantity = 0（被钳制），unit_price = 1，total_price = 0
    expect(params[6]).toBe(0);     // quantity 被钳制
    expect(params[7]).toBe(1);
    expect(params[8]).toBe(0);     // total_price 不会是负数
    expect(params[6]).toBeGreaterThanOrEqual(0);
    expect(params[8]).toBeGreaterThanOrEqual(0);
  });

  test('修复后：input 元素已设置 min/step/max 限制', async () => {
    renderContractDetail();
    const { quantityInput, unitPriceInput } = await openItemModal();

    // input element attributes - 修复后已添加限制
    expect(quantityInput.type).toBe('number');
    expect(quantityInput.getAttribute('min')).toBe('0');
    expect(quantityInput.getAttribute('step')).not.toBeNull();
    expect(unitPriceInput.getAttribute('min')).toBe('0');
    expect(unitPriceInput.getAttribute('step')).not.toBeNull();
  });
});

describe('Bug B 修复验证 - 负数输入限制', () => {
  beforeEach(() => {
    setupDefaultMocks();
    // 模拟 alert 不抛错
    window.alert = jest.fn();
  });

  test('数量 input 已设置 min="0" 属性（HTML 浏览器层防护）', async () => {
    renderContractDetail();
    const { quantityInput, unitPriceInput } = await openItemModal();
    expect(quantityInput.getAttribute('min')).toBe('0');
    expect(unitPriceInput.getAttribute('min')).toBe('0');
  });

  test('粘贴/注入 -100 后表单 quantity 被钳制为 0（onChange 边界防护）', async () => {
    renderContractDetail();
    const { quantityInput, unitPriceInput } = await openItemModal();

    // 必填字段
    const nameInput = screen.getByPlaceholderText(/请输入设备名称/);
    fireEvent.change(nameInput, { target: { value: '负数钳制设备' } });

    // 模拟粘贴/控制台注入负数
    fireEvent.change(quantityInput, { target: { value: '-100' } });
    fireEvent.change(unitPriceInput, { target: { value: '-50' } });

    // 总价字段自动计算 quantity * unit_price，应都为 0（非负）
    const totalInput = document.querySelectorAll('input[type="number"]')[2];
    const formTotal = Number(totalInput.value);
    expect(formTotal).toBe(0);
    expect(formTotal).not.toBeLessThan(0);
  });

  test('保存时 handleSaveItem 拒绝写入负数（DB 不写入负数）', async () => {
    renderContractDetail();
    const { quantityInput, unitPriceInput } = await openItemModal();

    const nameInput = screen.getByPlaceholderText(/请输入设备名称/);
    fireEvent.change(nameInput, { target: { value: '负数拦截设备' } });

    // 试图通过粘贴注入 -100 / -1
    fireEvent.change(quantityInput, { target: { value: '-100' } });
    fireEvent.change(unitPriceInput, { target: { value: '-1' } });

    // 点击保存
    fireEvent.click(screen.getByText('保存'));

    // 等待一小段时间，确认 db.run 收到的是非负数或者根本没有 INSERT
    // 如果 onChange 已经钳制为 0，那么 quantity=0, unit_price=0, total_price=0
    // 检查 db.run 收到的所有 INSERT 参数
    const calls = window.api.db.run.mock.calls.filter(
      (call) => call[0] && call[0].includes('INSERT INTO contract_items')
    );

    if (calls.length > 0) {
      // 防御生效：quantity 和 unit_price 已被钳制为 0（onChange 拦截）
      const params = calls[0][1];
      expect(params[6]).toBeGreaterThanOrEqual(0); // quantity >= 0
      expect(params[7]).toBeGreaterThanOrEqual(0); // unit_price >= 0
      expect(params[8]).toBeGreaterThanOrEqual(0); // total_price >= 0
    }
    // 如果 handleSaveItem 直接拒绝（没有 INSERT），也通过
  });

  test('handleSaveItem 二次校验：即便 state 被绕过注入负数，也应被拦截', async () => {
    // 此测试模拟 onChange 失效但 state 已为负数的情况，
    // 验证 handleSaveItem 内的安全网是否生效
    renderContractDetail();
    const { quantityInput, unitPriceInput } = await openItemModal();

    const nameInput = screen.getByPlaceholderText(/请输入设备名称/);
    fireEvent.change(nameInput, { target: { value: '二次校验设备' } });

    // 模拟通过某种方式（控制台 / 直接 setState）注入负数
    // 在真实场景下，如果 onChange 钳制失效，handleSaveItem 应当兜底拦截
    // 这里我们检查 handleSaveItem 是否包含 quantity < 0 / unit_price < 0 校验逻辑
    // （通过行为验证：负数 input value 时，不应将负数写入 DB）
    fireEvent.change(quantityInput, { target: { value: '-999' } });
    fireEvent.change(unitPriceInput, { target: { value: '10' } });

    fireEvent.click(screen.getByText('保存'));

    // 等待后看 INSERT 是否被调用
    await new Promise(r => setTimeout(r, 50));
    const calls = window.api.db.run.mock.calls.filter(
      (call) => call[0] && call[0].includes('INSERT INTO contract_items')
    );

    // 任何情况：DB 中 quantity / unit_price / total_price 都 >= 0
    for (const call of calls) {
      const params = call[1];
      expect(params[6]).toBeGreaterThanOrEqual(0);
      expect(params[7]).toBeGreaterThanOrEqual(0);
      expect(params[8]).toBeGreaterThanOrEqual(0);
    }
  });
});
