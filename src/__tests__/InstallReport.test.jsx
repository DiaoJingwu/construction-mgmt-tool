/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import InstallReport from '../../renderer/components/InstallReport';

const mockItems = [
  { id: 1, sort_order: 1, name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 325, total_price: 3250, remark: '', is_supplement: 0 },
];

const mockInstallData = {
  dates: ['2026-02-20', '2026-04-10'],
  items: [
    { item_id: 1, record_date: '2026-02-20', quantity: 4 },
    { item_id: 1, record_date: '2026-04-10', quantity: 4 },
  ],
};

describe('InstallReport', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('DISTINCT record_date')) return mockInstallData.dates.map(d => ({ record_date: d }));
      if (sql.includes('installation_items ii')) return mockInstallData.items;
      if (sql.includes('FROM contracts')) return [{ name: '测试合同' }];
      return [];
    });
    window.api.excel.generateWorkbook.mockReset();
    window.api.excel.generateWorkbook.mockResolvedValue('C:\\test\\安装报表.xlsx');
    window.api.shell.openPath.mockReset();
    window.api.shell.openPath.mockResolvedValue(null);
  });

  test('shows cross-table with dynamic date columns', async () => {
    render(<InstallReport contractId={1} items={mockItems} />);
    await screen.findByText('2026-02-20');
    expect(screen.getByText('枪机')).toBeInTheDocument();
    expect(screen.getByText('2026-04-10')).toBeInTheDocument();
  });

  test('shows summary columns', async () => {
    render(<InstallReport contractId={1} items={mockItems} />);
    await screen.findByText('已装合计');
    expect(screen.getByText('已装产值')).toBeInTheDocument();
    expect(screen.getByText('单价')).toBeInTheDocument();
    expect(screen.getByText('总价')).toBeInTheDocument();
  });

  test('导出Excel button calls generateWorkbook with the install matrix', async () => {
    render(<InstallReport contractId={1} items={mockItems} />);
    const exportBtn = await screen.findByText('导出Excel');
    fireEvent.click(exportBtn);

    await waitFor(() => {
      expect(window.api.excel.generateWorkbook).toHaveBeenCalledTimes(1);
    });

    const callArg = window.api.excel.generateWorkbook.mock.calls[0][0];
    expect(callArg.defaultName).toBe('测试合同-安装报表.xlsx');
    expect(callArg.sheets).toHaveLength(1);
    expect(callArg.sheets[0].name).toBe('安装报表');

    const rows = callArg.sheets[0].rows;
    // Header row: 7 fixed cols + 2 date cols + 3 summary cols (已装*)
    expect(rows[0]).toEqual(['序号', '设备名称', '规格型号', '单位', '合同量', '单价', '总价',
      '2026-02-20', '2026-04-10', '已装合计', '已装产值', '剩余']);
    // First item row: 4 (Feb) + 4 (Apr) = 8 total, value 8*325=2600, remaining 2
    expect(rows[1][0]).toBe(1);
    expect(rows[1][1]).toBe('枪机');
    expect(rows[1][7]).toBe(4);
    expect(rows[1][8]).toBe(4);
    expect(rows[1][9]).toBe(8);
    expect(rows[1][10]).toBe(2600);
    expect(rows[1][11]).toBe(2);

    expect(window.api.shell.openPath).toHaveBeenCalledWith('C:\\test\\安装报表.xlsx');
  });

  test('筛选框统一为 SearchInput，且没有计数文字', async () => {
    render(<InstallReport contractId={1} items={mockItems} />);
    const input = await screen.findByLabelText('按设备名称筛选');
    expect(input.closest('.search-input-wrap')).toBeTruthy();
    expect(document.querySelector('.search-input-icon')).toBeTruthy();
    // 输入后不再出现「显示 N / M 项」「导出范围：…」这类计数文字
    fireEvent.change(input, { target: { value: '枪' } });
    expect(screen.queryByText(/显示 \d+ \/ \d+ 项/)).toBeNull();
    expect(screen.queryByText(/导出范围/)).toBeNull();
  });

});
