/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import InstallationsTab from '../../renderer/components/InstallationsTab';

const mockItems = [
  { id: 1, name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 325, total_price: 3250 },
  { id: 2, name: '支架', spec: 'DS-1212', unit: '个', quantity: 10, unit_price: 35, total_price: 350 },
];

describe('InstallationsTab - empty state', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockReturnValue([]);
  });

  test('shows empty state', () => {
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    expect(screen.getByText(/暂无安装记录/)).toBeInTheDocument();
  });
});

describe('InstallationsTab - with records', () => {
  const mockInstallations = [
    { id: 1, contract_id: 1, record_date: '2026-02-20', customer_confirmed: 1, remark: '一期', created_at: '2026-02-20 10:00' },
    { id: 2, contract_id: 1, record_date: '2026-04-10', customer_confirmed: 0, remark: '', created_at: '2026-04-10 14:00' },
  ];

  const mockInstallItems = {
    1: [{ id: 1, item_id: 1, quantity: 4, remark: 'A栋', name: '枪机', spec: 'DS-2CD', unit: '台' }],
    2: [{ id: 2, item_id: 2, quantity: 2, remark: 'B栋', name: '支架', spec: 'DS-1212', unit: '个' }],
  };

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM installations WHERE')) return mockInstallations;
      if (sql.includes('FROM installation_items ii')) {
        return mockInstallItems[params?.[0]] || [];
      }
      if (sql.includes('attachments')) return [];
      return [];
    });
  });

  test('shows installation cards', async () => {
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    await screen.findByText('2026-02-20');
    expect(screen.getByText('2026-04-10')).toBeInTheDocument();
  });

  test('详情弹窗里不再有上传确认单按钮（已收敛到验收上传工作台）', async () => {
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    // 记录行上无操作按钮，需先点击待确认记录打开详情弹窗
    const pendingRow = (await screen.findByText('2026-04-10')).closest('tr');
    fireEvent.click(pendingRow);
    await screen.findByText(/安装详情/);
    const modal = document.querySelector('.modal-content');
    expect(within(modal).queryByText(/上传 PDF 确认/)).toBeNull();
    expect(within(modal).getByText(/图片库/)).toBeInTheDocument();
  });
});

describe('InstallationsTab — 导出项目验收单', () => {
  const mockInstallations = [
    { id: 1, contract_id: 1, record_date: '2026-02-20', customer_confirmed: 1, remark: '一期', created_at: '2026-02-20 10:00' },
    { id: 2, contract_id: 1, record_date: '2026-04-10', customer_confirmed: 0, remark: '', created_at: '2026-04-10 14:00' },
    { id: 3, contract_id: 1, record_date: '2026-05-01', customer_confirmed: 0, remark: '无设备', created_at: '2026-05-01 09:00' },
  ];

  const mockInstallItems = {
    1: [
      { id: 1, installation_id: 1, item_id: 1, quantity: 4, remark: 'A栋', name: '枪机', spec: 'DS-2CD', unit: '台' },
      { id: 2, installation_id: 1, item_id: 2, quantity: 1, remark: 'A栋', name: '支架', spec: 'DS-1212', unit: '个' },
    ],
    2: [
      { id: 3, installation_id: 2, item_id: 1, quantity: 2, remark: 'B栋', name: '枪机', spec: 'DS-2CD', unit: '台' },
    ],
    3: [],
  };

  const mockItems = [
    { id: 1, name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 325, total_price: 3250 },
    { id: 2, name: '支架', spec: 'DS-1212', unit: '个', quantity: 10, unit_price: 35, total_price: 350 },
  ];

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.word.generateAcceptance.mockClear();
    window.api.shell.openPath.mockClear();
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM installations WHERE')) return mockInstallations;
      if (sql.includes('FROM installation_items ii')) {
        return mockInstallItems[params?.[0]] || [];
      }
      if (sql.includes('attachments')) return [];
      return [];
    });
  });

  test('shows 导出项目验收单 button in toolbar when records exist', async () => {
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    expect(await screen.findByText('📋 导出项目验收单')).toBeInTheDocument();
  });

  test('clicking 导出项目验收单 opens multi-select modal', async () => {
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    await screen.findByText('📋 导出项目验收单');

    fireEvent.click(screen.getByText('📋 导出项目验收单'));
    expect(await screen.findByText(/选择安装记录/)).toBeInTheDocument();
  });

  test('modal shows installations with checkboxes', async () => {
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    await screen.findByText('📋 导出项目验收单');

    fireEvent.click(screen.getByText('📋 导出项目验收单'));
    await screen.findByText(/选择安装记录/);
    expect(screen.getAllByText('一期').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('已确认').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('待确认').length).toBeGreaterThanOrEqual(1);
  });

  test('生成验收单 button disabled when nothing selected', async () => {
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    await screen.findByText('📋 导出项目验收单');

    fireEvent.click(screen.getByText('📋 导出项目验收单'));
    await screen.findByText(/选择安装记录/);

    const generateBtn = screen.getByText('生成验收单');
    expect(generateBtn.closest('button')).toBeDisabled();
  });

  test('selecting installations and clicking generate calls word.generateAcceptance', async () => {
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    await screen.findByText('📋 导出项目验收单');

    fireEvent.click(screen.getByText('📋 导出项目验收单'));
    await screen.findByText(/选择安装记录/);

    const checkboxes = screen.getAllByRole('checkbox');
    fireEvent.click(checkboxes[0]);

    fireEvent.click(screen.getByText('生成验收单'));

    await waitFor(() => {
      expect(window.api.word.generateAcceptance).toHaveBeenCalledWith({
        contractId: 1,
        installationIds: expect.arrayContaining([1, 2]),
      });
    });
  });

  test('generateAcceptance opens file on success', async () => {
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    await screen.findByText('📋 导出项目验收单');

    fireEvent.click(screen.getByText('📋 导出项目验收单'));
    await screen.findByText(/选择安装记录/);

    const checkboxes = screen.getAllByRole('checkbox');
    fireEvent.click(checkboxes[0]);

    fireEvent.click(screen.getByText('生成验收单'));

    await waitFor(() => {
      expect(window.api.shell.openPath).toHaveBeenCalledWith('C:\\test\\项目验收单.docx');
    });
  });

  test('shows error alert on failure', async () => {
    window.api.word.generateAcceptance.mockRejectedValueOnce(new Error('测试错误'));
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    await screen.findByText('📋 导出项目验收单');

    fireEvent.click(screen.getByText('📋 导出项目验收单'));
    await screen.findByText(/选择安装记录/);

    const checkboxes = screen.getAllByRole('checkbox');
    fireEvent.click(checkboxes[0]);

    const alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});
    fireEvent.click(screen.getByText('生成验收单'));

    await waitFor(() => {
      expect(alertSpy).toHaveBeenCalledWith(expect.stringContaining('导出项目验收单失败'));
    });
    alertSpy.mockRestore();
  });

  test('installations with no items are disabled in modal', async () => {
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    await screen.findByText('📋 导出项目验收单');

    fireEvent.click(screen.getByText('📋 导出项目验收单'));
    await screen.findByText(/选择安装记录/);

    // 只看选择弹窗里的行（列表页本身也是表格）
    const modal = screen.getByText(/选择安装记录/).closest('.modal-content');
    const rows = modal.querySelectorAll('tbody tr');
    const disabledRow = Array.from(rows).find(r => r.textContent.includes('无设备'));
    expect(disabledRow).toBeTruthy();
    const disabledCheckbox = disabledRow.querySelector('input[type="checkbox"]');
    expect(disabledCheckbox).toBeDisabled();
  });
});
