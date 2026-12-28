/**
 * @jest-environment jsdom
 */
import React from 'react';
import ModuleNav from '../../jest-module-nav';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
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

const mockContract = { id: 1, name: '测试项目', contract_amount: 9425, status: '进行中' };
const mockItems = [
  { id: 1, contract_id: 1, sort_order: 1, category: '监控', name: '200万POE枪机', spec: 'DS-2CD2T47', unit: '台', quantity: 10, unit_price: 325, total_price: 3250, is_supplement: 0, remark: '' },
  { id: 2, contract_id: 1, sort_order: 2, category: '监控', name: '枪机支架', spec: 'DS-1212ZJ', unit: '个', quantity: 10, unit_price: 35, total_price: 350, is_supplement: 0, remark: '' },
  { id: 3, contract_id: 1, sort_order: 3, category: '线缆', name: '电源线2*1.5', spec: 'RVV2*1.5', unit: '米', quantity: 1000, unit_price: 2.9, total_price: 2900, is_supplement: 0, remark: '' },
  { id: 11, contract_id: 1, sort_order: 1, category: '配件', name: '额外支架', spec: 'EXTRA', unit: '个', quantity: 5, unit_price: 20, total_price: 100, is_supplement: 2, remark: '后补' },
];

// Default shipment items: item 1 has 8 shipped out of 10
const mockShipmentItems = [{ item_id: 1, total: 8 }, { item_id: 2, total: 5 }, { item_id: 3, total: 800 }];
const mockInstallationItems = [{ item_id: 1, total: 6 }, { item_id: 2, total: 3 }];

function setupDefaultMocks() {
  window.api.db.query.mockReset();
  window.api.db.run.mockReset();
  window.api.excel.generateWorkbook.mockReset();
  window.api.excel.parseWorkbook.mockReset();
  window.api.dialog.selectExcel.mockReset();
  window.api.shipment.batchImport.mockReset();
  window.api.installation.batchImport.mockReset();
  window.alert = jest.fn();

  window.api.excel.generateWorkbook.mockResolvedValue('C:\\test\\export.xlsx');
  window.api.shell.openPath.mockResolvedValue('');
  window.api.shipment.batchImport.mockResolvedValue({ count: 2 });
  window.api.installation.batchImport.mockResolvedValue({ count: 2 });

  window.api.db.query.mockImplementation((sql, params) => {
    const sqlStr = String(sql);
    if (sqlStr.includes('SELECT * FROM contracts')) return [mockContract];
    if (sqlStr.includes('SELECT * FROM contract_items')) return mockItems;
    if (sqlStr.includes('shipment_items') && sqlStr.includes('GROUP BY si.item_id')) {
      return mockShipmentItems;
    }
    if (sqlStr.includes('installation_items') && sqlStr.includes('GROUP BY ii.item_id')) {
      return mockInstallationItems;
    }
    if (sqlStr.includes('shipments ORDER BY')) return [];
    if (sqlStr.includes('installations ORDER BY')) return [];
    if (sqlStr.includes('outsource_orders')) return [];
    return [];
  });
}

async function navigateToTab(tabLabel) {
  const tab = await screen.findByText(tabLabel);
  fireEvent.click(tab);
  await waitFor(() => {
    // Ensure tab content is rendered
  });
}

describe('Batch import - Shipments tab', () => {
  beforeEach(() => {
    setupDefaultMocks();
    window.api.db.run.mockResolvedValue({ changes: 1, lastInsertRowid: 1 });
  });

  test('toolbar has download template and import buttons', async () => {
    renderContractDetail();
    await navigateToTab('发货记录');

    expect(await screen.findByText('下载模板')).toBeInTheDocument();
    expect(screen.getByText('导入')).toBeInTheDocument();
  });

  test('download template generates workbook with correct columns', async () => {
    renderContractDetail();
    await navigateToTab('发货记录');

    fireEvent.click(await screen.findByText('下载模板'));
    await waitFor(() => {
      expect(window.api.excel.generateWorkbook).toHaveBeenCalled();
    });

    const call = window.api.excel.generateWorkbook.mock.calls[0][0];
    const rows = call.sheets[0].rows;

    // Header: 7 fixed + 2 placeholder date cols
    expect(rows[0]).toEqual(['序号', '设备名称', '规格型号', '单位', '合同量', '单价', '总价', 'YYYY-__-__', 'YYYY-__-__']);

    // Data rows match sorted items
    expect(rows[1][1]).toBe('200万POE枪机');
    expect(rows[2][1]).toBe('枪机支架');
    expect(rows[3][1]).toBe('电源线2*1.5');

    // Supplement item has 补: prefix
    const supplementRow = rows.find(r => r[1] && String(r[1]).startsWith('补:'));
    expect(supplementRow).toBeTruthy();
    expect(supplementRow[1]).toBe('补:额外支架');
  });

  test('import excel parses date columns and shows preview', async () => {
    window.api.dialog.selectExcel.mockResolvedValue('C:\\test\\import.xlsx');
    window.api.excel.parseWorkbook.mockResolvedValue([
      ['序号', '设备名称', '规格型号', '单位', '合同量', '单价', '总价', '2025-01-15', '2025-03-20'],
      [1, '200万POE枪机', 'DS-2CD2T47', '台', 10, 325, 3250, 5, 3],
      [2, '枪机支架', 'DS-1212ZJ', '个', 10, 35, 350, 2, ''],
      [3, '电源线2*1.5', 'RVV2*1.5', '米', 1000, 2.9, 2900, '', ''],
      [4, '补:额外支架', 'EXTRA', '个', 5, 20, 100, '', ''],
    ]);

    renderContractDetail();
    await navigateToTab('发货记录');

    fireEvent.click(await screen.findByText('导入'));
    await waitFor(() => {
      expect(window.api.excel.parseWorkbook).toHaveBeenCalled();
    });

    // Preview modal should show
    await waitFor(() => {
      expect(screen.getByText('预览导入数据 — 发货记录')).toBeInTheDocument();
    });

    // 2 date columns with items → 2 records
    expect(screen.getByText('2025-01-15')).toBeInTheDocument();
    expect(screen.getByText('2025-03-20')).toBeInTheDocument();

    // Should show record count — check the summary text
    expect(screen.getByText(/将创建/)).toBeInTheDocument();
    expect(screen.getByText(/条发货记录/)).toBeInTheDocument();
  });

  test('import shows overflow warning when shipped exceeds contract_qty', async () => {
    window.api.dialog.selectExcel.mockResolvedValue('C:\\test\\import.xlsx');
    // Mock cumulative shipped → item 1 already has 8 shipped, importing 5 more = 13 > 10 contract_qty
    window.api.excel.parseWorkbook.mockResolvedValue([
      ['序号', '设备名称', '规格型号', '单位', '合同量', '单价', '总价', '2025-06-10'],
      [1, '200万POE枪机', 'DS-2CD2T47', '台', 10, 325, 3250, 5],
    ]);

    renderContractDetail();
    await navigateToTab('发货记录');

    fireEvent.click(await screen.findByText('导入'));
    await waitFor(() => {
      expect(screen.getByText('预览导入数据 — 发货记录')).toBeInTheDocument();
    });

    // Should show yellow overflow warning
    expect(screen.getByText(/超合同量/)).toBeInTheDocument();
    // Item name appears multiple times in preview - use getAllByText
    expect(screen.getAllByText(/200万POE枪机/).length).toBeGreaterThan(0);
  });

  test('import shows name mismatch warning', async () => {
    window.api.dialog.selectExcel.mockResolvedValue('C:\\test\\import.xlsx');
    // Row name doesn't match expected item name
    window.api.excel.parseWorkbook.mockResolvedValue([
      ['序号', '设备名称', '规格型号', '单位', '合同量', '单价', '总价', '2025-06-10'],
      [1, 'Different Name', 'DS-2CD2T47', '台', 10, 325, 3250, 5],
    ]);

    renderContractDetail();
    await navigateToTab('发货记录');

    fireEvent.click(await screen.findByText('导入'));
    await waitFor(() => {
      expect(screen.getByText('预览导入数据 — 发货记录')).toBeInTheDocument();
    });

    // Should show name mismatch warning
    expect(screen.getByText(/物料名称不匹配/)).toBeInTheDocument();
    expect(screen.getByText(/Different Name/)).toBeInTheDocument();
  });

  test('import parses Excel serial date numbers in header', async () => {
    window.api.dialog.selectExcel.mockResolvedValue('C:\\test\\import.xlsx');
    // Header with Excel serial dates (45806 = 2025-05-28, 45825 = 2025-06-16)
    window.api.excel.parseWorkbook.mockResolvedValue([
      ['序号', '设备名称', '规格型号', '单位', '合同量', '单价', '总价', 45806, 45825],
      [1, '200万POE枪机', 'DS-2CD2T47', '台', 10, 325, 3250, 5, 3],
      [2, '枪机支架', 'DS-1212ZJ', '个', 10, 35, 350, 2, ''],
    ]);

    renderContractDetail();
    await navigateToTab('发货记录');

    fireEvent.click(await screen.findByText('导入'));
    await waitFor(() => {
      expect(screen.getByText('预览导入数据 — 发货记录')).toBeInTheDocument();
    });

    // Serial numbers should be converted to ISO dates
    expect(screen.getByText('2025-05-28')).toBeInTheDocument();
    expect(screen.getByText('2025-06-16')).toBeInTheDocument();
  });

  test('empty date columns shows alert', async () => {
    window.api.dialog.selectExcel.mockResolvedValue('C:\\test\\import.xlsx');
    // No date-formatted columns
    window.api.excel.parseWorkbook.mockResolvedValue([
      ['序号', '设备名称', '规格型号', '单位', '合同量', '单价', '总价', '备注'],
      [1, '200万POE枪机', 'DS-2CD2T47', '台', 10, 325, 3250, 'test'],
    ]);

    renderContractDetail();
    await navigateToTab('发货记录');

    fireEvent.click(await screen.findByText('导入'));
    await waitFor(() => {
      const err = screen.getByRole('alert');
      expect(err).toHaveClass('alert-block', 'alert-block-dismissible', 'alert-block-danger');
      expect(err.textContent).toContain('未在表头中找到日期列');
    });
    expect(window.alert).not.toHaveBeenCalled();
  });

  test('confirm import calls shipment.batchImport and refreshes', async () => {
    window.api.dialog.selectExcel.mockResolvedValue('C:\\test\\import.xlsx');
    // Use quantities that stay within contract_qty (no overflow) so 确认导入 is visible
    window.api.excel.parseWorkbook.mockResolvedValue([
      ['序号', '设备名称', '规格型号', '单位', '合同量', '单价', '总价', '2025-01-15', '2025-03-20'],
      [1, '200万POE枪机', 'DS-2CD2T47', '台', 10, 325, 3250, 1, 1],
      [2, '枪机支架', 'DS-1212ZJ', '个', 10, 35, 350, 2, ''],
      [3, '电源线2*1.5', 'RVV2*1.5', '米', 1000, 2.9, 2900, '', 100],
    ]);

    renderContractDetail();
    await navigateToTab('发货记录');

    fireEvent.click(await screen.findByText('导入'));
    await waitFor(() => {
      expect(screen.getByText('预览导入数据 — 发货记录')).toBeInTheDocument();
    });

    // Click confirm
    fireEvent.click(screen.getByText('确认导入'));

    await waitFor(() => {
      expect(window.api.shipment.batchImport).toHaveBeenCalled();
    });

    const call = window.api.shipment.batchImport.mock.calls[0][0];
    expect(call.contractId).toBe(1);
    expect(call.imports).toHaveLength(2);
    expect(call.imports[0].date).toBe('2025-01-15');
    expect(call.imports[0].items).toHaveLength(2);
    expect(call.imports[1].date).toBe('2025-03-20');
    expect(call.imports[1].items).toHaveLength(2);

    // Should show success message
    await waitFor(() => {
      const ok = document.querySelector('.alert-block.alert-block-info[role="status"]');
      expect(ok).not.toBeNull();
      expect(ok).toHaveClass('alert-block-dismissible');
      expect(ok.textContent).toContain('成功导入 2 条发货记录');
    });
    expect(window.alert).not.toHaveBeenCalled();
  });

  test('cancel preview does not call batchImport', async () => {
    window.api.dialog.selectExcel.mockResolvedValue('C:\\test\\import.xlsx');
    window.api.excel.parseWorkbook.mockResolvedValue([
      ['序号', '设备名称', '规格型号', '单位', '合同量', '单价', '总价', '2025-01-15'],
      [1, '200万POE枪机', 'DS-2CD2T47', '台', 10, 325, 3250, 5],
    ]);

    renderContractDetail();
    await navigateToTab('发货记录');

    fireEvent.click(await screen.findByText('导入'));
    await waitFor(() => {
      expect(screen.getByText('预览导入数据 — 发货记录')).toBeInTheDocument();
    });

    // Click cancel
    const cancelBtn = screen.getByText('取消');
    fireEvent.click(cancelBtn);

    expect(window.api.shipment.batchImport).not.toHaveBeenCalled();
  });
});

describe('Batch import - Installations tab', () => {
  beforeEach(() => {
    setupDefaultMocks();
    window.api.db.run.mockResolvedValue({ changes: 1, lastInsertRowid: 1 });
  });

  test('toolbar has download template and import buttons', async () => {
    renderContractDetail();
    await navigateToTab('安装记录');

    expect(await screen.findByText('下载模板')).toBeInTheDocument();
    expect(screen.getByText('导入')).toBeInTheDocument();
  });

  test('confirm import calls installation.batchImport', async () => {
    window.api.dialog.selectExcel.mockResolvedValue('C:\\test\\import.xlsx');
    // Use quantities that stay within shipped_qty (no overflow) so 确认导入 is visible
    // item 1: shipped=8, installed=6, importing 1+1=2 → cumulative 8 <= 8 ✓
    window.api.excel.parseWorkbook.mockResolvedValue([
      ['序号', '设备名称', '规格型号', '单位', '合同量', '单价', '总价', '2025-01-15', '2025-03-20'],
      [1, '200万POE枪机', 'DS-2CD2T47', '台', 10, 325, 3250, 1, 1],
      [2, '枪机支架', 'DS-1212ZJ', '个', 10, 35, 350, 2, ''],
    ]);

    renderContractDetail();
    await navigateToTab('安装记录');

    fireEvent.click(await screen.findByText('导入'));
    await waitFor(() => {
      expect(screen.getByText('预览导入数据 — 安装记录')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('确认导入'));

    await waitFor(() => {
      expect(window.api.installation.batchImport).toHaveBeenCalled();
    });

    const call = window.api.installation.batchImport.mock.calls[0][0];
    expect(call.contractId).toBe(1);
    expect(call.imports).toHaveLength(2);
  });

  test('import shows red warning when install exceeds shipped', async () => {
    window.api.dialog.selectExcel.mockResolvedValue('C:\\test\\import.xlsx');
    // item 1 has 8 shipped, 6 already installed, importing 5 → 11 > 8 shipped
    window.api.excel.parseWorkbook.mockResolvedValue([
      ['序号', '设备名称', '规格型号', '单位', '合同量', '单价', '总价', '2025-06-10'],
      [1, '200万POE枪机', 'DS-2CD2T47', '台', 10, 325, 3250, 5],
    ]);

    renderContractDetail();
    await navigateToTab('安装记录');

    fireEvent.click(await screen.findByText('导入'));
    await waitFor(() => {
      expect(screen.getByText('预览导入数据 — 安装记录')).toBeInTheDocument();
    });

    // Red warning for install overflow
    expect(screen.getByText(/超已发量/)).toBeInTheDocument();
  });

  test('zero-quantity items are not sent to batch import', async () => {
    window.api.dialog.selectExcel.mockResolvedValue('C:\\test\\import.xlsx');
    // Use quantities within bounds so 确认导入 is visible
    // item 1: shipped=8, installed=6, importing 1 → cumulative 7 <= 8 ✓
    window.api.excel.parseWorkbook.mockResolvedValue([
      ['序号', '设备名称', '规格型号', '单位', '合同量', '单价', '总价', '2025-01-15'],
      [1, '200万POE枪机', 'DS-2CD2T47', '台', 10, 325, 3250, 1],
      [2, '枪机支架', 'DS-1212ZJ', '个', 10, 35, 350, ''],   // empty → 0
      [3, '电源线2*1.5', 'RVV2*1.5', '米', 1000, 2.9, 2900, 0], // zero
    ]);

    renderContractDetail();
    await navigateToTab('安装记录');

    fireEvent.click(await screen.findByText('导入'));
    await waitFor(() => {
      expect(screen.getByText('预览导入数据 — 安装记录')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('确认导入'));

    await waitFor(() => {
      expect(window.api.installation.batchImport).toHaveBeenCalled();
    });

    const call = window.api.installation.batchImport.mock.calls[0][0];
    // Only 1 record with 1 item (quantity > 0)
    expect(call.imports).toHaveLength(1);
    expect(call.imports[0].items).toHaveLength(1);
    expect(call.imports[0].items[0].item_id).toBe(1); // only item 1 has qty > 0
  });

  test('template name contains 安装导入模板', async () => {
    renderContractDetail();
    await navigateToTab('安装记录');

    fireEvent.click(await screen.findByText('下载模板'));
    await waitFor(() => {
      expect(window.api.excel.generateWorkbook).toHaveBeenCalled();
    });

    const call = window.api.excel.generateWorkbook.mock.calls[0][0];
    expect(call.defaultName).toContain('安装导入模板');
  });
});
