/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ShipmentReport from '../../renderer/components/ShipmentReport';

const mockItems = [
  { id: 1, sort_order: 1, category: '监控', name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 325, total_price: 3250, remark: '', is_supplement: 0 },
  { id: 2, sort_order: 2, category: '监控', name: '支架', spec: 'DS-1212', unit: '个', quantity: 10, unit_price: 35, total_price: 350, remark: '', is_supplement: 0 },
];

const mockShipmentData = {
  dates: ['2026-01-15', '2026-03-15'],
  items: [
    { item_id: 1, record_date: '2026-01-15', quantity: 5 },
    { item_id: 1, record_date: '2026-03-15', quantity: 3 },
    { item_id: 2, record_date: '2026-01-15', quantity: 5 },
  ],
};

describe('ShipmentReport', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('DISTINCT record_date')) return mockShipmentData.dates.map(d => ({ record_date: d }));
      if (sql.includes('shipment_items si')) return mockShipmentData.items;
      if (sql.includes('FROM contracts')) return [{ name: '测试合同' }];
      return [];
    });
    window.api.excel.generateWorkbook.mockReset();
    window.api.excel.generateWorkbook.mockResolvedValue('C:\\test\\发货报表.xlsx');
    window.api.shell.openPath.mockReset();
    window.api.shell.openPath.mockResolvedValue(null);
  });

  test('shows cross-table with dynamic date columns', async () => {
    render(<ShipmentReport contractId={1} items={mockItems} />);
    await screen.findByText('2026-01-15');
    expect(screen.getByText('枪机')).toBeInTheDocument();
    expect(screen.getByText('2026-03-15')).toBeInTheDocument();
  });

  test('shows summary columns', async () => {
    render(<ShipmentReport contractId={1} items={mockItems} />);
    await screen.findByText('已发合计');
    expect(screen.getByText('已发产值')).toBeInTheDocument();
    expect(screen.getByText('剩余')).toBeInTheDocument();
  });

  test('shows correct totals', async () => {
    render(<ShipmentReport contractId={1} items={mockItems} />);
    await screen.findByText('8');
    expect(screen.getByText('2,600')).toBeInTheDocument();
  });

  test('导出Excel button calls generateWorkbook with the report matrix', async () => {
    render(<ShipmentReport contractId={1} items={mockItems} />);
    // Wait for the report data to load (date columns rendered) before exporting.
    await screen.findByText('2026-01-15');
    const exportBtn = screen.getByText('导出Excel');
    fireEvent.click(exportBtn);

    await waitFor(() => {
      expect(window.api.excel.generateWorkbook).toHaveBeenCalledTimes(1);
    });

    const callArg = window.api.excel.generateWorkbook.mock.calls[0][0];
    expect(callArg.defaultName).toBe('测试合同-发货报表.xlsx');
    expect(callArg.sheets).toHaveLength(1);
    expect(callArg.sheets[0].name).toBe('发货报表');

    const rows = callArg.sheets[0].rows;
    // Header row: 7 fixed cols + 2 date cols + 3 summary cols
    expect(rows[0]).toEqual(['序号', '设备名称', '规格型号', '单位', '合同量', '单价', '总价',
      '2026-01-15', '2026-03-15', '已发合计', '已发产值', '剩余']);
    // First item row: shipped 5 (Jan) + 3 (Mar) = 8 total, value 8*325=2600, remaining 2
    expect(rows[1][0]).toBe(1);
    expect(rows[1][1]).toBe('枪机');
    expect(rows[1][4]).toBe(10);
    expect(rows[1][7]).toBe(5);
    expect(rows[1][8]).toBe(3);
    expect(rows[1][9]).toBe(8);
    expect(rows[1][10]).toBe(2600);
    expect(rows[1][11]).toBe(2);
    // Footer 合计 row: 20 total qty, total_price = 3600, day totals as values
    const footer = rows[rows.length - 1];
    expect(footer[0]).toBe('合计');
    expect(footer[4]).toBe(20);
    expect(footer[6]).toBe(3600);

    expect(window.api.shell.openPath).toHaveBeenCalledWith('C:\\test\\发货报表.xlsx');
  });

  test('导出Excel button reflects is_supplement marker prefix', async () => {
    const outsideContractItem = {
      id: 3, sort_order: 3, category: '监控', name: '网线', spec: 'CAT6', unit: '米',
      quantity: 100, unit_price: 5, total_price: 500, remark: '', is_supplement: 1,
    };
    render(<ShipmentReport contractId={1} items={[...mockItems, outsideContractItem]} />);
    await screen.findByText('2026-01-15');
    const exportBtn = screen.getByText('导出Excel');
    fireEvent.click(exportBtn);

    await waitFor(() => {
      expect(window.api.excel.generateWorkbook).toHaveBeenCalledTimes(1);
    });
    const rows = window.api.excel.generateWorkbook.mock.calls[0][0].sheets[0].rows;
    const outsideRow = rows.find(r => r[1] === '外:网线');
    expect(outsideRow).toBeDefined();
    expect(outsideRow[4]).toBe(100);
  });

  test('筛选框统一为 SearchInput，且没有计数文字', async () => {
    render(<ShipmentReport contractId={1} items={mockItems} />);
    const input = await screen.findByLabelText('按设备名称筛选');
    expect(input.closest('.search-input-wrap')).toBeTruthy();
    expect(document.querySelector('.search-input-icon')).toBeTruthy();
    // 输入后不再出现「显示 N / M 项」「导出范围：…」这类计数文字
    fireEvent.change(input, { target: { value: '枪' } });
    expect(screen.queryByText(/显示 \d+ \/ \d+ 项/)).toBeNull();
    expect(screen.queryByText(/导出范围/)).toBeNull();
  });

});
