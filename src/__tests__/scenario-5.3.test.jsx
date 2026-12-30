/**
 * @jest-environment jsdom
 *
 * 场景 5.3 + 5.4 + 5.5：记录安装 - 正常流程 / 超额校验 / 客户确认
 *
 * 需求③（2026-12-30）：安装录入/编辑弹窗改整页表单（InstallationFormPage），
 * 表单类断言改为直接挂表单主体；列表/抽屉断言仍挂 InstallationsTab。
 *
 * 场景 5.3：完整填写安装单
 *   - 日期 2026-06-18，选 A (id=1)，本次安装 10
 *   - 安装位置「1号楼3层」
 *   - 预期：INSERT 落库；保存成功后 onExit 返回列表（跨页 queueFlashId 定位）
 *
 * 场景 5.4：超额校验（阻止保存）
 *   - A 已发货 30，已安装 25
 *   - 再录一笔安装数量 10 → 25+10=35 > 30
 *   - 预期：「说明」列红字「超出已发货量 N」（口径⑦：行内红字已撤）；保存按钮仍可点；点击保存后被阻止并弹出 Toast
 *
 * 场景 5.5：客户确认
 *   - 确认状态只由验收上传单驱动，列表/抽屉不再有确认入口
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import InstallationsTab from '../../renderer/components/InstallationsTab';
import InstallationFormPage from '../../renderer/pages/forms/InstallationFormPage';

const mockItems = [
  { id: 1, name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 325, total_price: 3250 },
  { id: 2, name: '支架', spec: 'DS-1212', unit: '个', quantity: 10, unit_price: 35, total_price: 350 },
];

describe('场景 5.3 - 记录安装 - 正常流程', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM installations WHERE')) return [];
      if (sql.includes('COALESCE(SUM(si.quantity)')) {
        // handleSave shipped validation query: item_id 1 has been shipped 30
        return [{ item_id: 1, total: 30 }];
      }
      if (sql.includes('COALESCE(SUM(ii2.quantity)')) {
        // handleSave installed validation query: no prior installations
        return [];
      }
      if (sql.includes('SELECT si.item_id, SUM(si.quantity) as total FROM shipment_items si')) {
        // openSelectItems shipped query: item_id 1 has been shipped 30
        return [{ item_id: 1, total: 30 }];
      }
      if (sql.includes('SELECT ii.item_id, SUM(ii.quantity) as total FROM installation_items ii')) {
        return [];
      }
      if (sql.includes('FROM installation_items ii')) return [];
      return [];
    });
    window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 999 });
    window.alert = jest.fn(() => {});
  });

  test('整页表单：填日期、选 A 数量 10、位置 → 保存落库后 onExit 返回列表', async () => {
    const onExit = jest.fn();
    render(
      <InstallationFormPage contractId={1} recordId={null} items={mockItems} onExit={onExit} />
    );

    // 1) 整页表单页头（不再是弹窗）
    await screen.findByText('安装录入');
    expect(document.querySelector('.modal-overlay')).toBeNull();
    const dateInput = document.querySelector('input[type="date"]');
    expect(dateInput).toBeTruthy();
    fireEvent.change(dateInput, { target: { value: '2026-06-18' } });

    // 2) Click "从合同清单选择" to open the item selector
    fireEvent.click(screen.getByText('从合同清单选择'));

    // Wait for selector modal: it lists only shipped items (A). Confirm selection
    await waitFor(() => {
      expect(screen.getByText(/仅显示已发货设备/)).toBeInTheDocument();
    });
    const selModalsA = document.querySelectorAll('.modal-content');
    const selModalA = selModalsA[selModalsA.length - 1];
    const selCbA = selModalA.querySelector('input[type="checkbox"]');
    if (selCbA) fireEvent.click(selCbA);
    fireEvent.click(screen.getByText('确认'));

    // 3) 明细网格：找到枪机行，设置本次安装 10
    await waitFor(() => {
      expect(screen.getByText('枪机')).toBeInTheDocument();
    });
    const rows = document.querySelectorAll('tbody tr');
    let qtyInput = null;
    rows.forEach((row) => {
      if (row.textContent.includes('枪机') && row.querySelector('input[type="number"]')) {
        qtyInput = row.querySelector('input[type="number"]');
      }
    });
    expect(qtyInput).toBeTruthy();
    fireEvent.change(qtyInput, { target: { value: '10' } });

    // 4) Fill the position "1号楼3层"
    const positionInput = screen.getByPlaceholderText('安装位置');
    fireEvent.change(positionInput, { target: { value: '1号楼3层' } });

    // 5) 录入表单里已无「客户已确认安装」勾选框 —— 确认状态只由验收上传单驱动
    expect(document.querySelector('label input[type="checkbox"]')).toBeNull();

    // Click 保存（页头右侧）
    const saveBtn = screen.getByText('保存');
    expect(saveBtn).not.toBeDisabled();
    fireEvent.click(saveBtn);

    // Verify db.run called INSERT INTO installations with date=2026-06-18
    await waitFor(() => {
      const insertInstallations = window.api.db.run.mock.calls.filter(
        (call) => call[0] && call[0].includes('INSERT INTO installations')
      );
      expect(insertInstallations.length).toBeGreaterThan(0);
    });
    const insertInstallation = window.api.db.run.mock.calls.find(
      (call) => call[0] && call[0].includes('INSERT INTO installations')
    );
    // [contractId, record_date, remark] —— customer_confirmed 由 SQL 写死 0
    expect(insertInstallation[1][0]).toBe(1);
    expect(insertInstallation[1][1]).toBe('2026-06-18');

    // Verify db.run called INSERT INTO installation_items with quantity=10
    await waitFor(() => {
      const insertItems = window.api.db.run.mock.calls.filter(
        (call) => call[0] && call[0].includes('INSERT INTO installation_items')
      );
      expect(insertItems.length).toBeGreaterThan(0);
    });
    const insertItem = window.api.db.run.mock.calls.find(
      (call) => call[0] && call[0].includes('INSERT INTO installation_items')
    );
    // [installation_id, item_id, quantity, position]
    expect(insertItem[1][1]).toBe(1); // item_id
    expect(insertItem[1][2]).toBe(10); // quantity
    expect(insertItem[1][3]).toBe('1号楼3层'); // position

    // 保存成功后自动离开表单（列表重挂载时滚动定位 + 高亮）
    expect(onExit).toHaveBeenCalled();
  });

  test('M-2: 整页表单未改动点返回直接离开；有改动先弹应用内确认', async () => {
    const onExit = jest.fn();
    render(
      <InstallationFormPage contractId={1} recordId={null} items={mockItems} onExit={onExit} />
    );
    await screen.findByText('安装录入');
    expect(document.querySelector('input[type="date"]')).toBeTruthy();

    // 未改动 → 点「取消」直接 onExit，无确认框
    fireEvent.click(screen.getByText('取消'));
    expect(onExit).toHaveBeenCalledTimes(1);

    // 口径①/②（2026-12-30）：页头返回钮已撤——「取消」为唯一显式退出；
    // 改一下日期 → dirty；点「取消」先弹「尚未保存」确认，确认才离开
    fireEvent.change(document.querySelector('input[type="date"]'), { target: { value: '2026-06-19' } });
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    // 壳组件的「尚未保存」确认框按钮文案不是「确认删除」，直接按文本定位
    const box = await screen.findByText('尚未保存');
    expect(box.closest('.modal-content')).toBeTruthy();
    expect(onExit).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText('确定离开'));
    await waitFor(() => expect(onExit).toHaveBeenCalledTimes(2));
  });
});

describe('场景 5.4 - 超额校验（不阻止保存）', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    // A (item_id=1) shipped 30, already installed 25
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM installations WHERE')) return [];
      if (sql.includes('COALESCE(SUM(si.quantity)')) {
        // handleSave shipped validation query
        return [{ item_id: 1, total: 30 }];
      }
      if (sql.includes('COALESCE(SUM(ii2.quantity)')) {
        // handleSave installed validation query: 25 already installed
        return [{ item_id: 1, total: 25 }];
      }
      if (sql.includes('SELECT si.item_id, SUM(si.quantity) as total FROM shipment_items si')) {
        return [{ item_id: 1, total: 30 }];
      }
      if (sql.includes('SELECT ii.item_id, SUM(ii.quantity) as total FROM installation_items ii')) {
        return [{ item_id: 1, total: 25 }];
      }
      if (sql.includes('FROM installation_items ii')) return [];
      return [];
    });
    window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 1234 });
    window.alert = jest.fn(() => {});
  });

  test('再录一笔安装数量 10 → 「说明」列显示「超出已发货量 5」+ 保存按钮仍可点 + 保存被阻止', async () => {
    const onExit = jest.fn();
    render(
      <InstallationFormPage contractId={1} recordId={null} items={mockItems} onExit={onExit} />
    );

    // Open the install form page
    await screen.findByText('安装录入');
    const dateInput = document.querySelector('input[type="date"]');
    fireEvent.change(dateInput, { target: { value: '2026-06-20' } });

    // Open item selector
    fireEvent.click(screen.getByText('从合同清单选择'));
    await waitFor(() => {
      expect(screen.getByText(/仅显示已发货设备/)).toBeInTheDocument();
    });
    // Check the checkbox for 枪机 before confirming
    const selModalsB = document.querySelectorAll('.modal-content');
    const selModalB = selModalsB[selModalsB.length - 1];
    const selCbB = selModalB.querySelector('input[type="checkbox"]');
    if (selCbB) fireEvent.click(selCbB);
    fireEvent.click(screen.getByText('确认'));

    // Wait for the row in the detail grid
    await waitFor(() => {
      // The row should show 已发货=30 and 已安装=25
      const cells = document.querySelectorAll('td');
      const cellTexts = Array.from(cells).map((c) => c.textContent);
      expect(cellTexts).toContain('30'); // shipped
      expect(cellTexts).toContain('25'); // installed
    });

    // Set quantity = 10 on the 枪机 row
    const rows = document.querySelectorAll('tbody tr');
    let qtyInput = null;
    rows.forEach((row) => {
      if (row.textContent.includes('枪机') && row.querySelector('input[type="number"]')) {
        qtyInput = row.querySelector('input[type="number"]');
      }
    });
    expect(qtyInput).toBeTruthy();
    fireEvent.change(qtyInput, { target: { value: '10' } });

    // 口径③⑦（2026-12-30）：行内红字「超出!」已撤（裸 hex 一并消除）→「说明」列 .cell-note 红字
    const exceedTag = await screen.findByText('超出已发货量 5');
    expect(exceedTag).toHaveClass('cell-note');

    // Save button should still be enabled (not disabled by exceed)
    const saveBtn = screen.getByText('保存');
    expect(saveBtn).not.toBeDisabled();
    fireEvent.click(saveBtn);

    // Save is blocked by overflow validation: 顶部悬浮 danger Toast 出现 (async), no INSERT happens
    await waitFor(() => {
      const err = screen.getByRole('alert');
      expect(err).toHaveClass('toast', 'toast-danger');
      expect(err.textContent).toMatch(/1 行超出，已阻止保存：#1 /);
      expect(err.textContent).toContain('超出已发货量 5');
      expect(err.closest('.modal-alert-slot')).toBeNull();
    });
    expect(window.alert).not.toHaveBeenCalled();
    const insertItems = window.api.db.run.mock.calls.filter(
      (call) => call[0] && call[0].includes('INSERT INTO installation_items')
    );
    expect(insertItems.length).toBe(0);

    // 表单仍在页上（保存被阻止，不离开），也没有误触 onExit
    expect(screen.getByText('安装录入')).toBeInTheDocument();
    expect(onExit).not.toHaveBeenCalled();
  });
});

describe('场景 5.5 - 客户确认', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
  });

  test('安装详情抽屉不再有确认入口（确认状态改由验收上传工作台驱动）', async () => {
    // Initial state: one unconfirmed installation
    const mockInstallations = [
      { id: 1, contract_id: 1, record_date: '2026-06-18', customer_confirmed: 0, remark: '', created_at: '2026-06-18 10:00' },
    ];
    const mockInstallItems = {
      1: [{ id: 1, item_id: 1, quantity: 10, remark: '1号楼3层', name: '枪机', spec: 'DS-2CD', unit: '台' }],
    };

    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM installations WHERE')) return mockInstallations;
      if (sql.includes('FROM installation_items ii')) {
        return mockInstallItems[params?.[0]] || [];
      }
      if (sql.includes('attachments')) return [];
      return [];
    });
    window.api.db.run.mockImplementation(() => ({ changes: 0, lastInsertRowid: 0 }));

    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);

    // 列表状态列显示「待确认」tag
    const pendingTag = await screen.findByText('待确认');
    expect(pendingTag).toBeInTheDocument();
    // 卡片上不再有「客户确认并上传PDF」按钮
    expect(screen.queryByText(/客户确认并上传PDF/)).toBeNull();

    // 点击行打开详情抽屉
    const card = pendingTag.closest('tr');
    fireEvent.click(card);
    await screen.findByText(/安装详情/);
    const drawer = document.querySelector('.record-drawer-panel');

    // 抽屉内已无「📋 上传 PDF 确认」按钮
    expect(within(drawer).queryByText(/上传 PDF 确认/)).toBeNull();
    expect(within(drawer).getByText(/图片/)).toBeInTheDocument();

    // 整个安装 Tab 不再写确认状态
    const updates = window.api.db.run.mock.calls.filter(
      (call) => call[0] && call[0].includes('UPDATE installations SET customer_confirmed')
    );
    expect(updates.length).toBe(0);
    // 列表状态列与抽屉「确认状态」都会显示「待确认」
    expect(screen.getAllByText('待确认').length).toBeGreaterThan(0);
  });
});