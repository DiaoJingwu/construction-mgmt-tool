/**
 * @jest-environment jsdom
 *
 * 需求③（2026-12-30）：安装录入/编辑改走整页表单路由。
 * 本文件只测列表侧（表格/抽屉/导出/新增编辑按钮接线）；表单行为直接挂
 * InstallationFormPage（纯 props 组件，不碰路由）。
 */
import React from 'react';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import InstallationsTab from '../../renderer/components/InstallationsTab';
import InstallationFormPage from '../../renderer/pages/forms/InstallationFormPage';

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

  test('安装记录显示在表格里', async () => {
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    await screen.findByText('2026-02-20');
    expect(screen.getByText('2026-04-10')).toBeInTheDocument();
  });

  test('点行打开只读抽屉：抽屉里没有编辑与删除', async () => {
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    const table = await screen.findByTestId('installation-table');

    fireEvent.click(table.querySelectorAll('tbody tr')[1]);
    const drawer = await screen.findByText(/安装详情/);
    const panel = drawer.closest('.record-drawer-panel');
    expect(panel).toBeTruthy();
    expect(within(panel).queryByText('删除安装记录')).toBeNull();
    expect(within(panel).queryByText('编辑')).toBeNull();
  });

  test('详情抽屉里不再有上传确认单按钮（已收敛到验收上传工作台）', async () => {
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    const table = await screen.findByTestId('installation-table');

    fireEvent.click(table.querySelectorAll('tbody tr')[1]);
    const drawer = await screen.findByText(/安装详情/);
    const panel = drawer.closest('.record-drawer-panel');
    expect(within(panel).queryByText(/上传 PDF 确认/)).toBeNull();
    expect(within(panel).getByText(/图片/)).toBeInTheDocument();
  });
});

describe('InstallationsTab — 录入入口改整页表单', () => {
  const mockInstallations = [
    { id: 1, contract_id: 1, record_date: '2026-02-20', customer_confirmed: 1, remark: '一期', created_at: '2026-02-20 10:00' },
  ];
  const mockInstallItems = {
    1: [{ id: 1, item_id: 1, quantity: 4, remark: 'A栋', name: '枪机', spec: 'DS-2CD', unit: '台' }],
  };
  const mockItems = [
    { id: 1, name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 325, total_price: 3250 },
  ];

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockClear();
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM installations WHERE')) return mockInstallations;
      if (sql.includes('FROM installation_items ii')) {
        return mockInstallItems[params?.[0]] || [];
      }
      if (sql.includes('attachments')) return [];
      return [];
    });
  });

  test('列表页不再渲染录入弹窗：新增/编辑只触发路由回调', async () => {
    const onOpenForm = jest.fn();
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} onOpenForm={onOpenForm} />);
    const table = await screen.findByTestId('installation-table');

    expect(within(table).queryByTestId('installation-image-drop-zone')).toBeNull();
    expect(within(table).queryByTestId('installation-file-drop-zone')).toBeNull();

    // 新增 → 只回调 onOpenForm()，不弹表单
    fireEvent.click(screen.getByText(/^新增$/));
    expect(onOpenForm).toHaveBeenLastCalledWith();
    expect(screen.queryByText('安装录入')).toBeNull();

    // 行内编辑 → 回调 onOpenForm(recordId)，不弹表单
    fireEvent.click(within(table.querySelectorAll('tbody tr')[0]).getByText('编辑'));
    expect(onOpenForm).toHaveBeenLastCalledWith(1);
    expect(screen.queryByText('编辑安装')).toBeNull();
  });

  test('上传入口只在整页表单里，且只保留图片（附件入口已下线）', async () => {
    render(<InstallationFormPage contractId={1} recordId={null} items={mockItems} onExit={() => {}} />);
    await screen.findByText('安装录入');
    // 图片上传保留
    expect(screen.getByTestId('installation-image-drop-zone')).toBeInTheDocument();
    // 附件（PDF / Word）上传区下线
    expect(screen.queryByTestId('installation-file-drop-zone')).toBeNull();
  });

  test('表单里选好图片后先进入待上传队列，保存时才落库', async () => {
    window.api.file.selectFiles.mockResolvedValueOnce(['C:\\fake\\img1.png']);
    window.api.file.importFiles.mockResolvedValueOnce({
      files: [{ name: 'img1.png', filePath: 'files/aaa.png', fileType: 'image' }],
      failed: [],
    });

    render(<InstallationFormPage contractId={1} recordId={null} items={mockItems} onExit={() => {}} />);
    await screen.findByText('安装录入');

    fireEvent.click(screen.getByTestId('installation-image-drop-zone'));
    // 图片以缩略图方块显示（alt 文本即文件名）
    await waitFor(() => expect(screen.getByAltText('img1.png')).toBeInTheDocument());

    // 还没保存 → 不建附件记录
    expect(window.api.db.run).not.toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO attachments'),
      expect.anything()
    );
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
    expect(await screen.findByText('导出项目验收单')).toBeInTheDocument();
  });

  test('未勾选任何行时导出按钮禁用', async () => {
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    const exportBtn = await screen.findByRole('button', { name: /导出项目验收单/ });
    expect(exportBtn).toBeDisabled();
  });

  test('勾选后直接导出，不再弹多选窗口', async () => {
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    const table = await screen.findByTestId('installation-table');

    fireEvent.click(table.querySelectorAll('tbody input[type="checkbox"]')[0]);
    await waitFor(() => expect(screen.getByRole('button', { name: /导出项目验收单/ })).not.toBeDisabled());

    fireEvent.click(screen.getByRole('button', { name: /导出项目验收单/ }));
    await waitFor(() => {
      expect(window.api.word.generateAcceptance).toHaveBeenCalledWith({
        contractId: 1,
        installationIds: [1],
      });
    });
    // 不再有「选择安装记录」多选弹窗
    expect(screen.queryByText(/选择安装记录/)).toBeNull();
  });

  test('表头全选后导出带上全部 id', async () => {
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    const table = await screen.findByTestId('installation-table');

    fireEvent.click(table.querySelector('thead input[type="checkbox"]'));
    await waitFor(() => expect(screen.getByRole('button', { name: /导出项目验收单/ })).not.toBeDisabled());

    fireEvent.click(screen.getByRole('button', { name: /导出项目验收单/ }));
    await waitFor(() => {
      expect(window.api.word.generateAcceptance).toHaveBeenCalledWith({
        contractId: 1,
        installationIds: [1, 2, 3],
      });
    });
  });

  test('generateAcceptance opens file on success', async () => {
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    const table = await screen.findByTestId('installation-table');

    fireEvent.click(table.querySelectorAll('tbody input[type="checkbox"]')[0]);
    await waitFor(() => expect(screen.getByRole('button', { name: /导出项目验收单/ })).not.toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: /导出项目验收单/ }));

    await waitFor(() => {
      expect(window.api.shell.openPath).toHaveBeenCalledWith('C:\\test\\项目验收单.docx');
    });
  });

  test('shows error alert on failure', async () => {
    window.api.word.generateAcceptance.mockRejectedValueOnce(new Error('测试错误'));
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    const table = await screen.findByTestId('installation-table');

    fireEvent.click(table.querySelectorAll('tbody input[type="checkbox"]')[0]);
    await waitFor(() => expect(screen.getByRole('button', { name: /导出项目验收单/ })).not.toBeDisabled());

    const alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});
    fireEvent.click(screen.getByRole('button', { name: /导出项目验收单/ }));

    await waitFor(() => {
      const err = screen.getByRole('alert');
      expect(err).toHaveClass('toast', 'toast-danger');
      expect(err.textContent).toContain('导出项目验收单失败');
      expect(err.textContent).toContain('测试错误');
    });
    expect(alertSpy).not.toHaveBeenCalled();
    alertSpy.mockRestore();
  });

  test('数量列与附件列均下线，操作列是 编辑 / 删除', async () => {
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    const table = await screen.findByTestId('installation-table');

    expect(within(table).queryByText('数量')).toBeNull();
    expect(within(table).queryByText('附件')).toBeNull();

    const row = table.querySelectorAll('tbody tr')[0];
    expect(within(row).getByText('编辑')).toBeInTheDocument();
    expect(within(row).getByText('删除')).toBeInTheDocument();
  });
});