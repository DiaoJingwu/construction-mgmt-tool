/**
 * @jest-environment jsdom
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

const mockContract = { id: 1, name: '海怡英济项目', contract_amount: 9425, status: '进行中' };
const mockItems = [
  { id: 1, contract_id: 1, sort_order: 1, category: '监控', name: '200万POE枪机', spec: 'DS-2CD2T47', unit: '台', quantity: 10, unit_price: 325, total_price: 3250, is_supplement: 0, remark: '' },
  { id: 2, contract_id: 1, sort_order: 2, category: '监控', name: '枪机支架', spec: 'DS-1212ZJ', unit: '个', quantity: 10, unit_price: 35, total_price: 350, is_supplement: 0, remark: '' },
  { id: 3, contract_id: 1, sort_order: 3, category: '线缆', name: '电源线2*1.5', spec: 'RVV2*1.5', unit: '米', quantity: 1000, unit_price: 2.9, total_price: 2900, is_supplement: 0, remark: '' },
];

const mockShipped = [{ item_id: 1, total: 10 }];
const mockInstalled = [{ item_id: 1, total: 8 }];

function setupDefaultMocks() {
  window.api.db.query.mockReset();
  window.api.db.run.mockReset();
  window.api.db.query.mockImplementation((sql, params) => {
    if (sql.includes('SELECT * FROM contracts')) return [mockContract];
    if (sql.includes('SELECT * FROM contract_items')) return mockItems;
    if (sql.includes('is_supplement = 1')) return [];
    if (sql.includes('shipment_items') && sql.includes('GROUP BY')) return [
      { item_id: 1, total: 8 }, { item_id: 2, total: 5 }, { item_id: 3, total: 800 }
    ];
    if (sql.includes('shipment_items')) return [];
    if (sql.includes('installation_items') && sql.includes('GROUP BY')) return [
      { item_id: 1, total: 8 }, { item_id: 2, total: 3 }
    ];
    if (sql.includes('installation_items')) return [];
    if (sql.includes('shipments ORDER BY')) return [];
    if (sql.includes('installations ORDER BY')) return [];
    if (sql.includes('outsource_orders')) return [];
    return [];
  });
}

describe('ContractDetail - layout', () => {
  beforeEach(setupDefaultMocks);

  test('shows contract name', async () => {
    renderContractDetail();
    expect(await screen.findByText('海怡英济项目')).toBeInTheDocument();
  });

  test('shows 6 tabs', async () => {
    renderContractDetail();
    expect(await screen.findByText('合同清单')).toBeInTheDocument();
    expect(screen.getByText('发货记录')).toBeInTheDocument();
    expect(screen.getByText('安装记录')).toBeInTheDocument();
    expect(screen.getByText('外协记录')).toBeInTheDocument();
    expect(screen.getByText('发货报表')).toBeInTheDocument();
    expect(screen.getByText('安装报表')).toBeInTheDocument();
  });

  test('工具栏不再有「增补设备」按钮', async () => {
    renderContractDetail();
    await screen.findByText('海怡英济项目');
    expect(screen.queryByRole('button', { name: '增补设备' })).toBeNull();
  });
});

describe('Contract items tab - table', () => {
  beforeEach(setupDefaultMocks);

  test('shows contract items in table', async () => {
    renderContractDetail();
    expect(await screen.findByText('200万POE枪机')).toBeInTheDocument();
    expect(screen.getByText('枪机支架')).toBeInTheDocument();
    expect(screen.getByText('电源线2*1.5')).toBeInTheDocument();
  });

  test('shows shipped and installed quantities', async () => {
    renderContractDetail();
    const eights = await screen.findAllByText('8');
    expect(eights.length).toBe(2); // shipped=8 and installed=8 for item 1
  });
});

describe('Contract items tab - add item', () => {
  beforeEach(setupDefaultMocks);

  test('add new item button opens modal', async () => {
    renderContractDetail();
    const btns = await screen.findAllByText(/新增清单项/);
    fireEvent.click(btns[0]);
    const modalTexts = await screen.findAllByText(/新增清单项/);
    expect(modalTexts.length).toBe(2); // button + modal title
  });

  test('saves a new item', async () => {
    window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 5 });
    renderContractDetail();
    const buttons = await screen.findAllByText(/新增清单项/);
    fireEvent.click(buttons[0]);
    const nameInput = await screen.findByPlaceholderText(/请输入设备名称/);
    fireEvent.change(nameInput, { target: { value: '新设备' } });
    fireEvent.click(screen.getByText(/保存/));
    await waitFor(() => {
      expect(window.api.db.run).toHaveBeenCalled();
    });
  });
});

describe('Contract items tab - export Excel', () => {
  beforeEach(setupDefaultMocks);

  test('export button calls generateWorkbook', async () => {
    renderContractDetail();
    await screen.findByText('200万POE枪机');
    const btn = screen.getByText('导出Excel');
    fireEvent.click(btn);
    await waitFor(() => {
      expect(window.api.excel.generateWorkbook).toHaveBeenCalledWith(
        expect.objectContaining({ defaultName: expect.stringContaining('合同清单') })
      );
    });
  });

  test('export 包含「增补」列在第 11 位', async () => {
    // arrange: contract with at least 1 regular item; the import mock already
    // returns 3 mockItems with is_supplement: 0
    window.api.excel.generateWorkbook.mockClear();
    renderContractDetail();
    await screen.findByText('200万POE枪机');

    fireEvent.click(screen.getByRole('button', { name: '导出Excel' }));

    await waitFor(() => {
      expect(window.api.excel.generateWorkbook).toHaveBeenCalled();
    });

    const callArgs = window.api.excel.generateWorkbook.mock.calls[0][0];
    const header = callArgs.sheets[0].rows[0];
    expect(header).toContain('标记(0普通/1合同外/2增补)');
    expect(header.indexOf('标记(0普通/1合同外/2增补)')).toBe(10); // 0-indexed: position 11
    expect(header.indexOf('备注')).toBe(11);
    // Verify NO "补:" prefix in 系统分类 column for any item
    const dataRow = callArgs.sheets[0].rows[1];
    expect(dataRow[1]).not.toMatch(/^补:/);
  });
});

describe('Contract items tab - import Excel', () => {
  beforeEach(setupDefaultMocks);

  test('import button opens file dialog and parses workbook', async () => {
    window.api.dialog.selectExcel.mockResolvedValue('C:\\test\\import.xlsx');
    window.api.excel.parseWorkbook.mockResolvedValue([
      ['系统分类', '设备名称', '规格型号', '单位', '数量', '单价', '备注'],
      ['监控', '新摄像头', 'DS-2CD', '台', '5', '350', ''],
    ]);
    renderContractDetail();
    await screen.findByText('200万POE枪机');
    const btn = screen.getByText('导入Excel');
    fireEvent.click(btn);
    await waitFor(() => {
      expect(window.api.dialog.selectExcel).toHaveBeenCalled();
      expect(window.api.excel.parseWorkbook).toHaveBeenCalledWith('C:\\test\\import.xlsx');
      expect(window.api.db.run).toHaveBeenCalled();
    });
  });

  test('导入 Excel 时 row[10]="是" 识别为增补设备', async () => {
    window.api.dialog.selectExcel.mockReset();
    window.api.excel.parseWorkbook.mockReset();
    window.api.db.run.mockReset();
    window.api.dialog.selectExcel.mockResolvedValue('C:/test.xlsx');
    window.api.excel.parseWorkbook.mockResolvedValue([
      ['序号', '系统分类', '设备名称', '规格型号', '单位', '合同数量', '单价', '总价', '已发货', '已安装', '增补', '备注'],
      ['1', '暖通', '风机盘管', 'FP-204', '台', '10', '800', '8000', '0', '0', '是', '补单'],
      ['2', '监控', '枪机', 'DS-2CD', '台', '5', '300', '1500', '0', '0', '', ''],
    ]);

    renderContractDetail();
    await screen.findByText('200万POE枪机');

    fireEvent.click(screen.getByRole('button', { name: '导入Excel' }));

    await waitFor(() => {
      const inserts = window.api.db.run.mock.calls.filter(([sql]) =>
        sql.includes('INSERT INTO contract_items')
      );
      expect(inserts.length).toBe(2);
    });

    const inserts = window.api.db.run.mock.calls.filter(([sql]) =>
      sql.includes('INSERT INTO contract_items')
    );
    expect(inserts[0][1][9]).toBe(2);   // 第一个 item 是增补 (is_supplement = params[9]), '是' → 2
    expect(inserts[1][1][9]).toBe(0);   // 第二个 item 不是增补
  });
});

describe('Contract metadata edit', () => {
  beforeEach(setupDefaultMocks);

  test('shows edit contract info button', async () => {
    renderContractDetail();
    expect(await screen.findByText('编辑项目信息')).toBeInTheDocument();
  });

  test('click edit opens modal with 7 metadata fields', async () => {
    renderContractDetail();
    await screen.findByText('海怡英济项目');
    fireEvent.click(screen.getByText('编辑项目信息'));

    expect(await screen.findByPlaceholderText('合同编号')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('甲方单位名称')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('签约单位')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('配送地址')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('收货联系人')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('乙方负责人')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('项目概况')).toBeInTheDocument();
  });

  test('saves contract metadata via contract.update', async () => {
    window.api.contract.update.mockClear();
    renderContractDetail();
    await screen.findByText('海怡英济项目');

    fireEvent.click(screen.getByText('编辑项目信息'));
    await screen.findByPlaceholderText('合同编号');

    fireEvent.change(screen.getByPlaceholderText('合同编号'), { target: { value: 'XM-2025-001' } });
    fireEvent.change(screen.getByPlaceholderText('甲方单位名称'), { target: { value: '测试甲方' } });

    fireEvent.click(screen.getByText('保存'));

    await waitFor(() => {
      expect(window.api.contract.update).toHaveBeenCalledWith({
        id: 1,
        fields: expect.objectContaining({
          contract_no: 'XM-2025-001',
          client_name: '测试甲方',
        }),
      });
    });
  });

  test('edit button loads existing metadata into form', async () => {
    // Mock contract with existing metadata
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM contracts WHERE id = ?')) return [{
        ...mockContract,
        contract_no: 'OLD-001',
        client_name: '老甲方',
        our_rep: '老负责人',
      }];
      if (sql.includes('SELECT * FROM contract_items')) return mockItems;
      if (sql.includes('shipment_items')) return [];
      if (sql.includes('installation_items')) return [];
      if (sql.includes('shipments ORDER BY')) return [];
      if (sql.includes('installations ORDER BY')) return [];
      if (sql.includes('outsource_orders')) return [];
      return [];
    });

    renderContractDetail();
    await screen.findByText('海怡英济项目');
    fireEvent.click(screen.getByText('编辑项目信息'));
    await screen.findByPlaceholderText('合同编号');

    // Verify existing values are pre-filled
    expect(screen.getByPlaceholderText('合同编号').value).toBe('OLD-001');
    expect(screen.getByPlaceholderText('甲方单位名称').value).toBe('老甲方');
    expect(screen.getByPlaceholderText('乙方负责人').value).toBe('老负责人');
  });
});

describe('Contract items tab - empty state', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) return [mockContract];
      if (sql.includes('SELECT * FROM contract_items')) return [];
      return [];
    });
  });

  test('shows empty state message', async () => {
    renderContractDetail();
    expect(await screen.findByText(/暂无清单项/)).toBeInTheDocument();
  });
});
