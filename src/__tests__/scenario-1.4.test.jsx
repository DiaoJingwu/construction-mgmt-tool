/**
 * 场景 1.4：数据库初始化（首次写入）
 *
 * 前置条件：场景 1.3 之后（弹窗已打开）
 * 操作：输入「测试项目A」，点确定
 * 预期结果：
 *   - 弹窗关闭
 *   - Dashboard 显示该合同
 *   - 下拉框自动选中「测试项目A」
 *   - 数据库文件被创建（在本测试中通过 mock window.api 验证 SQL 调用）
 *   - 合同金额为 0
 *
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Dashboard from '../../renderer/pages/Dashboard';
import AppShell from '../../renderer/components/AppShell';

function renderDashboard() {
  return render(
    <MemoryRouter>
      <AppShell>
        <Dashboard />
      </AppShell>
    </MemoryRouter>
  );
}

// 通用 mock：第一次拉取 contracts 返空（首次打开空状态），之后返新建合同
function makeContractsQuery(contract) {
  let firstLoad = true;
  return (sql) => {
    if (sql.includes('SELECT * FROM contracts')) {
      if (firstLoad) {
        firstLoad = false;
        return [];
      }
      return [contract];
    }
    // 注意：UNION ALL 的 SQL 中也含 shipment_items / installation_items / outsource_orders
    // 必须先匹配 UNION ALL
    if (sql.includes('UNION ALL')) return [];
    if (sql.includes('shipment_items')) return [{ total: 0 }];
    if (sql.includes('installation_items')) return [{ total: 0 }];
    if (sql.includes('outsource_orders')) return [{ total: 0 }];
    return [];
  };
}

describe('场景 1.4：数据库初始化（首次写入）', () => {
  beforeEach(() => {
    // 首次打开：数据库为空，没有任何合同
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.api.db.query.mockReturnValue([]);
  });

  test('1.4.1 空状态下点击「新建项目」可打开弹窗', async () => {
    renderDashboard();
    // 空状态：显示「新建项目」按钮
    const btn = await screen.findByRole('button', { name: /新建项目/ });
    fireEvent.click(btn);
    // 弹窗可见，含「请输入项目名称」标签
    expect(await screen.findByText(/请输入项目名称/)).toBeInTheDocument();
    // 输入框可用
    const input = screen.getByPlaceholderText(/项目名称/);
    expect(input).toBeInTheDocument();
  });

  test('1.4.2 输入「测试项目A」并点确定：触发正确的 INSERT SQL', async () => {
    // 模拟 db.run 返回新插入合同的 id
    window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 1 });
    renderDashboard();

    // 打开弹窗
    const newBtn = await screen.findByRole('button', { name: /新建项目/ });
    fireEvent.click(newBtn);

    // 输入项目名称
    const input = await screen.findByPlaceholderText(/项目名称/);
    fireEvent.change(input, { target: { value: '测试项目A' } });

    // 点击「确定」
    const okBtn = screen.getByRole('button', { name: /确定/ });
    fireEvent.click(okBtn);

    // 验证 db.run 接收了正确的 INSERT SQL 和参数
    await waitFor(() => {
      expect(window.api.db.run).toHaveBeenCalledWith(
        'INSERT INTO contracts (name) VALUES (?)',
        ['测试项目A']
      );
    });
  });

  test('1.4.3 点确定后弹窗关闭', async () => {
    window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 1 });
    renderDashboard();

    // 打开弹窗
    fireEvent.click(await screen.findByRole('button', { name: /新建项目/ }));
    expect(await screen.findByText(/请输入项目名称/)).toBeInTheDocument();

    // 提交
    const input = screen.getByPlaceholderText(/项目名称/);
    fireEvent.change(input, { target: { value: '测试项目A' } });
    fireEvent.click(screen.getByRole('button', { name: /确定/ }));

    // 弹窗消失
    await waitFor(() => {
      expect(screen.queryByText(/请输入项目名称/)).not.toBeInTheDocument();
    });
  });

  test('1.4.4 提交后下拉框自动选中新建合同「测试项目A」', async () => {
    window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 1 });
    const newContract = {
      id: 1,
      name: '测试项目A',
      contract_amount: 0,
      status: '进行中',
      created_at: '2026-06-22 10:00:00',
    };
    window.api.db.query.mockImplementation(makeContractsQuery(newContract));

    renderDashboard();

    // 打开弹窗并提交
    fireEvent.click(await screen.findByRole('button', { name: /新建项目/ }));
    const input = await screen.findByPlaceholderText(/项目名称/);
    fireEvent.change(input, { target: { value: '测试项目A' } });
    fireEvent.click(screen.getByRole('button', { name: /确定/ }));

    // 等待下拉框渲染
    await waitFor(() => {
      const select = screen.getByRole('combobox');
      expect(select).toBeInTheDocument();
    });

    // 下拉框中应有「测试项目A」选项且被选中
    await waitFor(() => {
      const options = screen.getAllByRole('option');
      const matched = options.find((o) => o.textContent === '测试项目A');
      expect(matched).toBeDefined();
      expect(matched.selected).toBe(true);
    });
  });

  test('1.4.5 合同金额为 0', async () => {
    window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 1 });
    const newContract = {
      id: 1,
      name: '测试项目A',
      contract_amount: 0,
      status: '进行中',
      created_at: '2026-06-22 10:00:00',
    };
    window.api.db.query.mockImplementation(makeContractsQuery(newContract));

    renderDashboard();

    // 打开弹窗并提交
    fireEvent.click(await screen.findByRole('button', { name: /新建项目/ }));
    const input = await screen.findByPlaceholderText(/项目名称/);
    fireEvent.change(input, { target: { value: '测试项目A' } });
    fireEvent.click(screen.getByRole('button', { name: /确定/ }));

    // 等待 Dashboard 渲染完统计卡：合同金额应显示为 0
    await waitFor(() => {
      // 标题「合同金额」应可见
      expect(screen.getByText('合同金额')).toBeInTheDocument();
    });

    // 找到「合同金额」对应卡片的数值（0）
    const labels = screen.getAllByText('合同金额');
    expect(labels.length).toBeGreaterThan(0);
    // 检查合同金额卡片：紧邻的兄弟元素是 .value
    // 直接通过统计卡片 DOM 校验
    const statCards = document.querySelectorAll('.stat-card');
    expect(statCards.length).toBe(5);
    // 第一个 stat-card 是「合同金额」
    const contractAmountCard = statCards[0];
    const valueEl = contractAmountCard.querySelector('.value');
    expect(valueEl).toBeTruthy();
    expect(valueEl.textContent.trim()).toBe('0');
  });

  test('1.4.6 SQL 写入后，Dashboard 重新拉取合同列表（SELECT * FROM contracts）', async () => {
    window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 1 });
    const newContract = {
      id: 1,
      name: '测试项目A',
      contract_amount: 0,
      status: '进行中',
      created_at: '2026-06-22 10:00:00',
    };
    const seenSelectContracts = jest.fn();
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) {
        seenSelectContracts();
        return [newContract];
      }
      if (sql.includes('UNION ALL')) return [];
      if (sql.includes('shipment_items')) return [{ total: 0 }];
      if (sql.includes('installation_items')) return [{ total: 0 }];
      if (sql.includes('outsource_orders')) return [{ total: 0 }];
      return [];
    });

    renderDashboard();
    // 初始加载一次 SELECT * FROM contracts
    await waitFor(() => expect(seenSelectContracts).toHaveBeenCalled());

    // 打开弹窗并提交
    fireEvent.click(await screen.findByRole('button', { name: /新建项目/ }));
    const input = await screen.findByPlaceholderText(/项目名称/);
    fireEvent.change(input, { target: { value: '测试项目A' } });
    fireEvent.click(screen.getByRole('button', { name: /确定/ }));

    // 提交后 handleCreateContract 内部会 setSelectedId 再触发 loadData
    // loadData 内部又会查 SELECT * FROM contracts
    await waitFor(() => {
      expect(seenSelectContracts.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
  });

  test('1.4.7 整个流程汇总：写入 → 选中 → 渲染（端到端）', async () => {
    window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 1 });
    const newContract = {
      id: 1,
      name: '测试项目A',
      contract_amount: 0,
      status: '进行中',
      created_at: '2026-06-22 10:00:00',
    };
    window.api.db.query.mockImplementation(makeContractsQuery(newContract));

    renderDashboard();

    // 1) 空状态显示「暂无项目」
    expect(await screen.findByText(/暂无项目/)).toBeInTheDocument();

    // 2) 点「新建项目」打开弹窗
    fireEvent.click(screen.getByRole('button', { name: /新建项目/ }));
    expect(await screen.findByText(/请输入项目名称/)).toBeInTheDocument();

    // 3) 输入项目名称
    const input = screen.getByPlaceholderText(/项目名称/);
    fireEvent.change(input, { target: { value: '测试项目A' } });

    // 4) 点「确定」
    fireEvent.click(screen.getByRole('button', { name: /确定/ }));

    // 5) 弹窗关闭
    await waitFor(() => {
      expect(screen.queryByText(/请输入项目名称/)).not.toBeInTheDocument();
    });

    // 6) Dashboard 显示「测试项目A」
    await waitFor(() => {
      expect(screen.getByText('测试项目A')).toBeInTheDocument();
    });

    // 7) db.run 收到的 INSERT 语句和参数正确
    expect(window.api.db.run).toHaveBeenCalledWith(
      'INSERT INTO contracts (name) VALUES (?)',
      ['测试项目A']
    );

    // 8) 下拉框中「测试项目A」被选中
    await waitFor(() => {
      const options = screen.getAllByRole('option');
      const matched = options.find((o) => o.textContent === '测试项目A');
      expect(matched).toBeDefined();
      expect(matched.selected).toBe(true);
    });

    // 9) 合同金额为 0
    const statCards = document.querySelectorAll('.stat-card');
    expect(statCards.length).toBe(5);
    const valueEl = statCards[0].querySelector('.value');
    expect(valueEl.textContent.trim()).toBe('0');
  });
});
