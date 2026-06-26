/**
 * @jest-environment jsdom
 *
 * 场景 5.3 + 5.4 + 5.5：记录安装 - 正常流程 / 超额校验 / 客户确认
 *
 * 场景 5.3：完整填写安装单
 *   - 日期 2026-06-18，选 A (id=1)，本次安装 10
 *   - 安装位置「1号楼3层」
 *   - 客户确认 ✓
 *   - 预期：安装卡片新增；清单项「已安装」联动；点 ✕ 按钮可关闭弹窗 (M-2)
 *
 * 场景 5.4：超额校验（阻止保存）
 *   - A 已发货 30，已安装 25
 *   - 再录一笔安装数量 10 → 25+10=35 > 30
 *   - 预期：该行显示红色「超出!」标签；保存按钮仍可点；点击保存后被阻止并弹出提示
 *
 * 场景 5.5：客户确认
 *   - 对未确认安装点确认
 *   - 预期：状态变「已确认」；DB 中 customer_confirmed 从 0 变 1 (M-7)
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import InstallationsTab from '../../renderer/components/InstallationsTab';

const mockItems = [
  { id: 1, name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 325, total_price: 3250 },
  { id: 2, name: '支架', spec: 'DS-1212', unit: '个', quantity: 10, unit_price: 35, total_price: 350 },
];

// helper: find all DOM inputs of a given type/role scoped to a container element
function getInputsByPlaceholder(container, placeholderRegex) {
  return Array.from(container.querySelectorAll('input, textarea')).filter((el) => {
    return el.placeholder && placeholderRegex.test(el.placeholder);
  });
}

describe('场景 5.3 - 记录安装 - 正常流程', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    // Default: no installations initially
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

  test('点「记录安装」打开弹窗 → 填日期、选 A 数量 10、位置、确认 → 保存后安装卡片新增', async () => {
    const onDataChange = jest.fn();
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={onDataChange} />);

    // 1) Click "记录安装" button
    const recordBtn = screen.getByText('记录安装');
    fireEvent.click(recordBtn);

    // Modal opens — the date input is the only type="date" input in the DOM
    await screen.findByText('安装录入');
    const dateInput = document.querySelector('input[type="date"]');
    expect(dateInput).toBeTruthy();
    fireEvent.change(dateInput, { target: { value: '2026-06-18' } });

    // 2) Click "从合同清单选择" to open the item selector
    fireEvent.click(screen.getByText('从合同清单选择'));

    // Wait for selector modal: it lists only shipped items (A).
    // Confirm selection
    await waitFor(() => {
      // The selector overlay shows the header "选择合同清单项（仅显示已发货设备）"
      expect(screen.getByText(/仅显示已发货设备/)).toBeInTheDocument();
    });
    // Check the checkbox for 枪机 before confirming
    const selModalsA = document.querySelectorAll('.modal-content');
    const selModalA = selModalsA[selModalsA.length - 1];
    const selCbA = selModalA.querySelector('input[type="checkbox"]');
    if (selCbA) fireEvent.click(selCbA);
    fireEvent.click(screen.getByText('确定'));

    // Back in main modal: find the row for item 1 (枪机) and set quantity to 10
    await waitFor(() => {
      expect(screen.getByText('枪机')).toBeInTheDocument();
    });
    // The quantity input has no placeholder, so locate by table row containing 枪机
    const rows = document.querySelectorAll('tbody tr');
    let qtyInput = null;
    rows.forEach((row) => {
      if (row.textContent.includes('枪机') && row.querySelector('input[type="number"]')) {
        qtyInput = row.querySelector('input[type="number"]');
      }
    });
    expect(qtyInput).toBeTruthy();
    fireEvent.change(qtyInput, { target: { value: '10' } });

    // 3) Fill the position "1号楼3层" (placeholder is 安装位置)
    const positionInput = screen.getByPlaceholderText('安装位置');
    fireEvent.change(positionInput, { target: { value: '1号楼3层' } });

    // 4) Tick "客户已确认安装" — find checkbox by its sibling label text
    const confirmCheckbox = document.querySelector('label input[type="checkbox"]');
    expect(confirmCheckbox).toBeTruthy();
    expect(confirmCheckbox.checked).toBe(false);
    fireEvent.click(confirmCheckbox);
    expect(confirmCheckbox.checked).toBe(true);

    // Click 保存
    const saveBtn = screen.getByText('保存');
    expect(saveBtn).not.toBeDisabled();
    fireEvent.click(saveBtn);

    // Verify db.run called INSERT INTO installations with date=2026-06-18 and customer_confirmed=1
    await waitFor(() => {
      const insertInstallations = window.api.db.run.mock.calls.filter(
        (call) => call[0] && call[0].includes('INSERT INTO installations')
      );
      expect(insertInstallations.length).toBeGreaterThan(0);
    });
    const insertInstallation = window.api.db.run.mock.calls.find(
      (call) => call[0] && call[0].includes('INSERT INTO installations')
    );
    // [contractId, record_date, customer_confirmed, remark]
    expect(insertInstallation[1][0]).toBe(1);
    expect(insertInstallation[1][1]).toBe('2026-06-18');
    expect(insertInstallation[1][2]).toBe(1);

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

    // onDataChange callback should fire after save
    expect(onDataChange).toHaveBeenCalled();
  });

  test('M-2: 点安装弹窗的关闭按钮可关闭弹窗', async () => {
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);

    // Open modal
    fireEvent.click(screen.getByText('记录安装'));

    // Modal visible — confirm "安装录入" header
    await screen.findByText('安装录入');
    expect(document.querySelector('input[type="date"]')).toBeTruthy();

    // 数据录入弹窗不再支持点击遮罩关闭，改为点击头部 ✕ 按钮
    const closeBtn = document.querySelector('.modal-header button');
    expect(closeBtn).toBeTruthy();
    fireEvent.click(closeBtn);

    // Modal should be closed
    await waitFor(() => {
      expect(document.querySelector('.modal-overlay')).toBeNull();
    });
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

  test('再录一笔安装数量 10 → 行显示红色「超出!」标签 + 保存按钮仍可点 + 保存被阻止', async () => {
    const onDataChange = jest.fn();
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={onDataChange} />);

    // Open the install modal
    fireEvent.click(screen.getByText('记录安装'));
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
    fireEvent.click(screen.getByText('确定'));

    // Wait for the row in the main modal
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

    // Verify red "超出!" label appears (25+10=35 > 30)
    const exceedTag = await screen.findByText('超出!');
    expect(exceedTag).toBeInTheDocument();
    // The tag should be styled in red
    expect(exceedTag.style.color).toBe('rgb(198, 40, 40)');

    // Save button should still be enabled (not disabled by exceed)
    const saveBtn = screen.getByText('保存');
    expect(saveBtn).not.toBeDisabled();
    fireEvent.click(saveBtn);

    // Save is blocked by overflow validation: alert is called (async), no INSERT happens
    await waitFor(() => {
      expect(window.alert).toHaveBeenCalled();
    });
    const insertItems = window.api.db.run.mock.calls.filter(
      (call) => call[0] && call[0].includes('INSERT INTO installation_items')
    );
    expect(insertItems.length).toBe(0);

    // Modal should still be open (save didn't close it)
    expect(screen.getByText('安装录入')).toBeInTheDocument();
  });
});

describe('场景 5.5 - 客户确认', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
  });

  test('对未确认安装点确认 → 状态变「已确认」+ DB 中 customer_confirmed 从 0 变 1', async () => {
    // Initial state: one unconfirmed installation
    const mockInstallations = [
      { id: 1, contract_id: 1, record_date: '2026-06-18', customer_confirmed: 0, remark: '', created_at: '2026-06-18 10:00' },
    ];
    const mockInstallItems = {
      1: [{ id: 1, item_id: 1, quantity: 10, remark: '1号楼3层', name: '枪机', spec: 'DS-2CD', unit: '台' }],
    };

    let confirmUpdateCalled = false;
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM installations WHERE')) {
        // After confirm, the row should appear as confirmed=1
        if (confirmUpdateCalled) {
          return [{ ...mockInstallations[0], customer_confirmed: 1 }];
        }
        return mockInstallations;
      }
      if (sql.includes('FROM installation_items ii')) {
        return mockInstallItems[params?.[0]] || [];
      }
      if (sql.includes('attachments')) return [];
      return [];
    });
    window.api.db.run.mockImplementation((sql, params) => {
      if (sql.includes('UPDATE installations SET customer_confirmed = 1')) {
        confirmUpdateCalled = true;
        expect(params[0]).toBe(1); // record id
        return { changes: 1, lastInsertRowid: 1 };
      }
      return { changes: 0, lastInsertRowid: 0 };
    });
    // Mock file API for PDF upload
    window.api.file.selectFiles.mockResolvedValue(['test/confirm.pdf']);
    window.api.file.saveFile.mockResolvedValue('dest/confirm.pdf');

    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);

    // 卡片上显示「待确认」tag，但操作按钮已移至详情弹窗
    const pendingTag = await screen.findByText('待确认');
    expect(pendingTag).toBeInTheDocument();
    // 卡片上不再有「客户确认并上传PDF」按钮
    expect(screen.queryByText(/客户确认并上传PDF/)).toBeNull();

    // 点击卡片打开详情弹窗
    const card = pendingTag.closest('.card');
    fireEvent.click(card);
    await screen.findByText(/安装详情/);
    const modal = document.querySelector('.modal-content');

    // 弹窗内有「📋 上传 PDF 确认」按钮
    const uploadBtn = within(modal).getByText(/上传 PDF 确认/);
    expect(uploadBtn).toBeInTheDocument();

    // 点击上传按钮 → 触发 PDF 上传流程
    fireEvent.click(uploadBtn);

    // Verify db.run was called with UPDATE installations SET customer_confirmed = 1
    await waitFor(() => {
      const updates = window.api.db.run.mock.calls.filter(
        (call) => call[0] && call[0].includes('UPDATE installations SET customer_confirmed = 1')
      );
      expect(updates.length).toBeGreaterThan(0);
    });
    const updateCall = window.api.db.run.mock.calls.find(
      (call) => call[0] && call[0].includes('UPDATE installations SET customer_confirmed = 1')
    );
    expect(updateCall[1][0]).toBe(1); // record id

    // After loadData reload, the card should now show "已确认" tag
    await waitFor(() => {
      expect(screen.getByText('已确认')).toBeInTheDocument();
    });
    expect(screen.queryByText('待确认')).toBeNull();
  });
});
