/**
 * @jest-environment jsdom
 *
 * 场景 B：项目管理页（合同列表 + 新建 + 编辑 + 删除）
 *  - 列表来自 ContractContext（与顶栏切换器同源）
 *  - 新建：contract.create → contract.update 补全元数据
 *  - 编辑：contract.update
 *  - 删除：需键入完整项目名 → contract.remove → 刷新列表
 *
 * 注：合同名在顶栏切换器（option）与列表行里都会出现，
 *     所以列表相关断言一律限定在 .detail-table 内。
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import AppShell from '../../renderer/components/AppShell';
import ContractsPage from '../../renderer/pages/ContractsPage';

const CONTRACTS = [
  { id: 1, name: '海怡英济项目', contract_no: 'XM-001', client_name: '海怡建设单位', contract_amount: 100000, status: '进行中', created_at: '2026-01-15' },
  { id: 2, name: '阳光花园项目', contract_no: '', client_name: '', contract_amount: 200000, status: '已完工', created_at: '2026-02-10' },
];

function setupMocks(contracts = CONTRACTS) {
  window.api.db.query.mockReset();
  window.api.db.run.mockReset();
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('SELECT * FROM contracts')) return contracts;
    return [];
  });
}

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location">{location.pathname + location.search}</span>;
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/contracts']}>
      <AppShell>
        <LocationProbe />
        <Routes>
          <Route path="/contracts" element={<ContractsPage />} />
          <Route path="/contract/:id" element={<div>合同详情页</div>} />
        </Routes>
      </AppShell>
    </MemoryRouter>
  );
}

/** 列表区域（排除顶栏切换器里的同名 option） */
function table() {
  return within(document.querySelector('.detail-table'));
}

describe('场景 B · 项目管理页', () => {
  beforeEach(() => setupMocks());
  afterEach(() => { window.api.db.query.mockReset(); });

  test('列表渲染合同名称 / 编号 / 甲方 / 金额 / 状态', async () => {
    renderPage();
    await waitFor(() => {
      expect(table().getByText('海怡英济项目')).toBeInTheDocument();
    });
    expect(table().getByText('XM-001')).toBeInTheDocument();
    expect(table().getByText('海怡建设单位')).toBeInTheDocument();
    expect(table().getByText('100,000')).toBeInTheDocument();
    expect(table().getByText('进行中')).toBeInTheDocument();
    expect(table().getByText('已完工')).toBeInTheDocument();
  });

  test('点击行 → 进入该合同详情', async () => {
    renderPage();
    await waitFor(() => {
      expect(table().getByText('阳光花园项目')).toBeInTheDocument();
    });
    fireEvent.click(table().getByText('阳光花园项目'));
    await waitFor(() => {
      expect(screen.getByTestId('location').textContent).toBe('/contract/2');
    });
  });

  test('键盘可达：行获得焦点后按 Enter / Space 打开详情', async () => {
    renderPage();
    await waitFor(() => {
      expect(table().getByText('阳光花园项目')).toBeInTheDocument();
    });
    const row = table().getByText('阳光花园项目').closest('tr');
    // 删掉行内「打开」按钮后，行本身必须可聚焦
    expect(row.getAttribute('tabindex')).toBe('0');

    fireEvent.keyDown(row, { key: 'Enter' });
    await waitFor(() => {
      expect(screen.getByTestId('location').textContent).toBe('/contract/2');
    });
  });

  test('新增项目 → 先 create 再 update 补全元数据', async () => {
    renderPage();
    await waitFor(() => {
      expect(table().getByText('海怡英济项目')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: '新增项目' }));

    const nameInput = await screen.findByPlaceholderText('项目名称');
    fireEvent.change(nameInput, { target: { value: '新项目C' } });
    fireEvent.change(await screen.findByPlaceholderText('合同编号'), { target: { value: 'XM-009' } });
    fireEvent.click(screen.getByText('保存'));

    await waitFor(() => {
      expect(window.api.db.run).toHaveBeenCalledWith(
        'INSERT INTO contracts (name) VALUES (?)',
        ['新项目C']
      );
    });
    await waitFor(() => {
      expect(window.api.db.run).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE contracts SET'),
        expect.arrayContaining(['XM-009'])
      );
    });
  });

  test('编辑项目 → 弹窗含 10 个元数据字段（四行并排/长文本独占）、回填既有值，保存只发 contract.update', async () => {
    renderPage();
    await waitFor(() => {
      expect(table().getByText('海怡英济项目')).toBeInTheDocument();
    });
    fireEvent.click(table().getAllByText('编辑')[0]);

    // 10 个元数据字段（2026-12-30 批注：签约单位→乙方单位名称、收货联系人→收货人姓名、
    // 联系电话→收货人联系方式，新增甲方负责人；编辑入口已收敛到项目管理页行内）
    expect(await screen.findByPlaceholderText('合同编号')).toBeInTheDocument();
    ['甲方单位名称', '乙方单位名称', '收货人姓名', '收货人联系方式', '甲方负责人', '乙方负责人', '配送地址', '项目概况'].forEach(ph => {
      expect(screen.getByPlaceholderText(ph)).toBeInTheDocument();
    });

    // 并排规则：4 个 .form-row 各含 2 字段（甲方负责人与乙方负责人同行）；两个长文本独占一行
    const rows = document.querySelectorAll('.modal-content .form-row');
    expect(rows).toHaveLength(4);
    rows.forEach(r => expect(r.querySelectorAll('.form-group')).toHaveLength(2));
    expect(screen.getByPlaceholderText('甲方负责人').closest('.form-row')).toContainElement(
      screen.getByPlaceholderText('乙方负责人')
    );
    expect(screen.getByPlaceholderText('配送地址').closest('.form-row')).toBeNull();
    expect(screen.getByPlaceholderText('项目概况').closest('.form-row')).toBeNull();

    // 既有值回填
    const noInput = screen.getByPlaceholderText('合同编号');
    expect(noInput.value).toBe('XM-001');
    expect(screen.getByPlaceholderText('甲方单位名称').value).toBe('海怡建设单位');

    fireEvent.change(noInput, { target: { value: 'XM-002' } });
    fireEvent.click(screen.getByText('保存'));

    await waitFor(() => {
      expect(window.api.db.run).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE contracts SET'),
        expect.arrayContaining(['XM-002'])
      );
    });
  });

  test('页眉已移除：「新增项目」按钮在列表左上方的工具条内', async () => {
    renderPage();
    await waitFor(() => {
      expect(table().getByText('海怡英济项目')).toBeInTheDocument();
    });
    expect(document.querySelector('.page-header')).toBeNull();

    const btn = screen.getByRole('button', { name: '新增项目' });
    const toolbar = btn.closest('.toolbar');
    expect(toolbar).toBeTruthy();
    expect(toolbar.querySelector('.toolbar-left')).toBeTruthy();
    // 按钮在工具条左侧（DOM 顺序 = 视觉左侧）
    expect(toolbar.firstElementChild).toBe(btn.parentElement);
  });

  test('删除项目：必须键入完整项目名才能确认，确认后调用 contract.remove', async () => {
    renderPage();
    await waitFor(() => {
      expect(table().getByText('海怡英济项目')).toBeInTheDocument();
    });
    fireEvent.click(table().getAllByText('删除')[0]);

    // astryx Button 的禁用态用 aria-disabled（保持焦点可达），不是原生 disabled 属性
    const confirmBtn = await screen.findByText('确认删除');
    expect(confirmBtn.closest('button')).toHaveAttribute('aria-disabled', 'true');
    // 禁用态下点「确认删除」不应触发删除
    fireEvent.click(confirmBtn);
    expect(window.api.db.run).not.toHaveBeenCalledWith('DELETE FROM contracts WHERE id = ?', [1]);

    const input = await screen.findByPlaceholderText('请输入「海怡英济项目」');
    fireEvent.change(input, { target: { value: '海怡英济项目' } });
    await waitFor(() =>
      expect(screen.getByText('确认删除').closest('button')).not.toHaveAttribute('aria-disabled', 'true')
    );
    fireEvent.click(screen.getByText('确认删除'));

    await waitFor(() => {
      expect(window.api.db.run).toHaveBeenCalledWith(
        'DELETE FROM contracts WHERE id = ?',
        [1]
      );
    });
  });

  test('删除弹窗：蒙版点击不关闭，只有 ✕ 关闭', async () => {
    renderPage();
    await waitFor(() => {
      expect(table().getByText('海怡英济项目')).toBeInTheDocument();
    });
    fireEvent.click(table().getAllByText('删除')[0]);
    await screen.findByPlaceholderText('请输入「海怡英济项目」');

    fireEvent.click(document.querySelector('.modal-overlay'));
    expect(document.querySelector('.modal-overlay')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    await waitFor(() => {
      expect(document.querySelector('.modal-overlay')).toBeNull();
    });
  });

  test('空列表 → 工具条常驻唯一「新增项目」入口，空态不再重复放按钮', async () => {
    setupMocks([]);
    renderPage();
    await waitFor(() => {
      expect(screen.getAllByText('暂无项目').length).toBeGreaterThan(0);
    });
    // 收敛后全页只有工具条一个「新增项目」入口（空态仅文字引导，不放重复按钮）
    const btns = screen.getAllByRole('button', { name: '新增项目' });
    expect(btns).toHaveLength(1);
    expect(btns[0].closest('.toolbar')).toBeTruthy();
  });
});

/**
 * 项目归档状态（进行中 / 归档）
 *
 *  - 归档行整行置灰，只剩「恢复」（编辑 / 删除禁用）
 *  - 点「归档」走确认弹窗，确认后写 contracts.status
 *  - 顶部状态筛选：全部 / 进行中 / 归档
 *  - 归档行仍可整行点击进入项目（只读查看）
 */
describe('场景 B · 归档状态', () => {
  const ARCHIVED_CONTRACTS = [
    { id: 1, name: '海怡英济项目', contract_no: 'XM-001', client_name: '海怡建设单位', contract_amount: 100000, status: '进行中', created_at: '2026-01-15' },
    { id: 3, name: '已归档项目', contract_no: 'XM-003', client_name: '某建设单位', contract_amount: 300000, status: '归档', created_at: '2026-03-01' },
  ];

  beforeEach(() => setupMocks(ARCHIVED_CONTRACTS));
  afterEach(() => { window.api.db.query.mockReset(); });

  test('进行中的行有「归档」入口，归档行只剩「恢复」', async () => {
    renderPage();
    await waitFor(() => {
      expect(table().getByText('海怡英济项目')).toBeInTheDocument();
    });

    const activeRow = table().getByText('海怡英济项目').closest('tr');
    const activeActions = within(activeRow.querySelector('.row-actions'));
    expect(activeActions.getByText('归档')).toBeInTheDocument();
    expect(activeActions.getByText('编辑')).toBeInTheDocument();
    expect(activeActions.getByText('删除')).toBeInTheDocument();

    const archivedRow = table().getByText('已归档项目').closest('tr');
    const archivedActions = within(archivedRow.querySelector('.row-actions'));
    expect(archivedActions.getByText('恢复')).toBeInTheDocument();
    expect(archivedActions.queryByText('编辑')).toBeNull();
    expect(archivedActions.queryByText('删除')).toBeNull();
    expect(archivedActions.queryByText('归档')).toBeNull();
  });

  test('归档行整行置灰（row-archived）', async () => {
    renderPage();
    await waitFor(() => {
      expect(table().getByText('已归档项目')).toBeInTheDocument();
    });
    expect(table().getByText('已归档项目').closest('tr').className).toContain('row-archived');
    expect(table().getByText('海怡英济项目').closest('tr').className).not.toContain('row-archived');
  });

  test('点「归档」→ 确认弹窗 → 确认后写入 status = 归档', async () => {
    renderPage();
    await waitFor(() => {
      expect(table().getByText('海怡英济项目')).toBeInTheDocument();
    });
    fireEvent.click(within(table().getByText('海怡英济项目').closest('tr')).getByText('归档'));

    const confirmBtn = await screen.findByText('确认归档');
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(window.api.db.run).toHaveBeenCalledWith(
        'UPDATE contracts SET status = ? WHERE id = ?',
        ['归档', 1]
      );
    });
  });

  test('点「恢复」→ 确认弹窗 → 确认后写入 status = 进行中', async () => {
    renderPage();
    await waitFor(() => {
      expect(table().getByText('已归档项目')).toBeInTheDocument();
    });
    fireEvent.click(within(table().getByText('已归档项目').closest('tr')).getByText('恢复'));

    fireEvent.click(await screen.findByText('确认恢复'));

    await waitFor(() => {
      expect(window.api.db.run).toHaveBeenCalledWith(
        'UPDATE contracts SET status = ? WHERE id = ?',
        ['进行中', 3]
      );
    });
  });

  test('归档弹窗：蒙版点击不关闭，只有 ✕ 关闭', async () => {
    renderPage();
    await waitFor(() => {
      expect(table().getByText('海怡英济项目')).toBeInTheDocument();
    });
    fireEvent.click(within(table().getByText('海怡英济项目').closest('tr')).getByText('归档'));
    await screen.findByText('确认归档');

    fireEvent.click(document.querySelector('.modal-overlay'));
    expect(document.querySelector('.modal-overlay')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    await waitFor(() => {
      expect(document.querySelector('.modal-overlay')).toBeNull();
    });
  });

  test('状态筛选：切到「归档」只显示归档项目', async () => {
    renderPage();
    await waitFor(() => {
      expect(table().getByText('海怡英济项目')).toBeInTheDocument();
    });
    fireEvent.click(within(document.querySelector('.segmented')).getByText('归档'));

    await waitFor(() => {
      expect(table().queryByText('海怡英济项目')).toBeNull();
    });
    expect(table().getByText('已归档项目')).toBeInTheDocument();
  });

  test('状态筛选：切到「进行中」只显示进行中项目', async () => {
    renderPage();
    await waitFor(() => {
      expect(table().getByText('海怡英济项目')).toBeInTheDocument();
    });
    fireEvent.click(within(document.querySelector('.segmented')).getByText('进行中'));

    await waitFor(() => {
      expect(table().queryByText('已归档项目')).toBeNull();
    });
    expect(table().getByText('海怡英济项目')).toBeInTheDocument();
  });

  test('归档项目仍可整行点击进入详情（只读查看）', async () => {
    renderPage();
    await waitFor(() => {
      expect(table().getByText('已归档项目')).toBeInTheDocument();
    });
    fireEvent.click(table().getByText('已归档项目'));
    await waitFor(() => {
      expect(screen.getByTestId('location').textContent).toBe('/contract/3');
    });
  });
});
