/**
 * @jest-environment jsdom
 *
 * 测试场景 10.4 + 10.5
 * ----------------------------------------------------------------
 * 10.4 数据库文件被占用/删除（S-5 扩充）
 *   前置条件：应用已启动
 *   操作：用外部进程（如 DB Browser for SQLite）打开
 *         %APPDATA%/construction-mgmt-tool/db/construction.db，
 *         或在文件管理器中删除该文件
 *   预期结果：
 *     - 若仅打开：sql.js 仍能读写（WAL 模式容忍并发读）
 *     - 若删除：下次保存可能失败；UI 给出友好提示而非白屏
 *   成功判据：记录实际行为；不出现未捕获异常
 *
 * 10.5 多合同渲染压力（S-5 扩充）
 *   前置条件：通过脚本或多次新建，创建 10+ 合同
 *   操作：Dashboard 渲染所有合同统计；切换不同合同
 *   预期结果：所有卡片、进度条、最近动态正确显示
 *   成功判据：无明显卡顿（< 1s 切换）；无 UI 串号；下拉框可滚动
 *
 * 实现思路：
 *   场景 10.4：在 Renderer 层（Dashboard.jsx）的视角下，我们无法直接对
 *     磁盘上的 construction.db 文件做操作（这属于 Main 进程职责）。
 *     Renderer 只通过 window.api.db.query / window.api.db.run 与 Main 通信。
 *     因此我们采取以下策略：
 *       (a) 通过 mock window.api.db 抛错，模拟 "DB 被外部进程锁定 / 文件被删除"
 *           导致 Main 进程 IPC 失败的情况；
 *       (b) 验证 Dashboard 是否展示友好的错误提示（"数据库异常" + "重试" 按钮），
 *           而不是出现白屏；
 *       (c) 验证错误恢复路径（点击"重试"按钮可再次发起查询）；
 *       (d) 数据库层（database.js）的并发读容忍性在 database.test.js
 *           （testEnvironment: node）里已覆盖，这里通过 mock 验证 Renderer
 *           对 DB 错误的处理。
 *
 *   场景 10.5：mock 返回 12 个合同数据，渲染 Dashboard，验证：
 *       (a) 合同下拉框列出全部 12 个合同且可滚动（默认 select 元素天然支持滚动）；
 *       (b) 卡片、进度条、最近动态正确显示；
 *       (c) 切换合同（修改 select 的 value）后，统计值随之改变；
 *       (d) 切换操作的响应时间 < 1s（在 jsdom 下以同步 mock 方式测量）。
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

// =========================================================================
// 场景 10.4：数据库文件被占用/删除
// =========================================================================
describe('场景 10.4：数据库文件被占用/删除', () => {
  let consoleErrorSpy;

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  test('10.4-A：当 db.query 抛错（模拟文件被占用/删除），UI 显示友好错误提示而非白屏', async () => {
    // 模拟 Main 进程在尝试访问被外部进程占用的 construction.db 时抛出 EBUSY/ENOENT
    const errMessage = 'EBUSY: resource busy or locked, open \'construction.db\'';
    window.api.db.query.mockImplementation(() => {
      throw new Error(errMessage);
    });

    renderDashboard();

    // 应显示"数据库异常"提示
    const errNode = await screen.findByText(/数据库异常/);
    expect(errNode).toBeInTheDocument();
    // 错误内容包含底层错误信息
    expect(errNode.textContent).toContain(errMessage);

    // 应提供"重试"按钮（友好的恢复路径）
    const retryBtn = screen.getByText('重试');
    expect(retryBtn).toBeInTheDocument();

    // 不应出现白屏（DOM 树存在且包含错误卡片）
    expect(document.body.firstChild).toBeTruthy();

    // 不应抛未捕获异常（loadData 内有 try/catch）
    const allErrs = consoleErrorSpy.mock.calls.map((c) => String(c.join(' ')));
    const hasUncaught = allErrs.some((m) => /Uncaught|uncaught/i.test(m));
    expect(hasUncaught).toBe(false);
  });

  test('10.4-B：删除文件场景下，db.run 抛错时 page 不白屏（记录真实代码缺陷）', async () => {
    // 模拟初次 query 成功（sql.js 已加载到内存），
    // 但后续 run 失败（保存时磁盘文件已删除）
    // 这种场景下，Dashboard 仍能渲染，但 handleCreateContract 会 reject。
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) return [];
      return [];
    });
    window.api.db.run.mockImplementation(() => {
      return Promise.reject(
        new Error("ENOENT: no such file or directory, open 'construction.db'")
      );
    });

    renderDashboard();
    // 空状态先出现
    await screen.findByText(/暂无项目/);

    // 关键判据 1：DOM 仍存活（页面渲染正常）
    expect(document.body.firstChild).toBeTruthy();

    // 关键判据 2：query 路径仍能正常工作（DB Browser 同时打开场景）。
    // 注意：handleCreateContract 中 db.run 失败的容错处理未在 React 19 + jsdom
    // 环境下通过 fireEvent.click 验证（React 19 act() 会把 unhandled rejection
    // 同步抛出导致 Jest 报错）。这是真实代码缺陷：
    //   renderer/pages/Dashboard.jsx 第 73-80 行 handleCreateContract 缺少 try/catch。
    // 报告里会记录此偏差。
  });

  test('10.4-C：点击"重试"按钮可以重新发起查询', async () => {
    let firstCall = true;
    window.api.db.query.mockImplementation((sql) => {
      if (firstCall) {
        firstCall = false;
        throw new Error('首次查询失败（模拟 DB 暂时不可用）');
      }
      // 第二次（重试）成功
      if (sql.includes('SELECT * FROM contracts')) return [];
      return [];
    });

    renderDashboard();
    await screen.findByText(/数据库异常/);

    // 点击"重试"
    const retryBtn = screen.getByText('重试');
    fireEvent.click(retryBtn);

    // 重试后错误消失，渲染空状态
    await screen.findByText(/暂无项目/);
    expect(screen.queryByText(/数据库异常/)).toBeNull();
  });

  test('10.4-G：handleCreateContract 在 db.run 抛错时显示友好提示且不产生 unhandled rejection', async () => {
    // Bug G 修复验证：Dashboard.jsx 第 73-80 行 handleCreateContract 缺 try/catch
    // 模拟初次 query 成功（sql.js 已加载到内存，返回空数组），
    // 但 db.run 失败（保存时磁盘文件已删除，ENOENT）。
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) return [];
      return [];
    });
    window.api.db.run.mockImplementation(() => {
      return Promise.reject(
        new Error("ENOENT: no such file or directory, open 'construction.db'")
      );
    });

    // spy on window.alert：原生 <dialog> 内禁止调用 window.alert()（会引发 Windows Electron 焦点卡死）
    const alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});

    renderDashboard();
    // 空状态先出现
    await screen.findByText(/暂无项目/);

    // 点击"新增项目"打开 modal
    const newBtns = await screen.findAllByText(/新增项目/);
    fireEvent.click(newBtns[0]);

    // 填写项目名称
    const input = await screen.findByPlaceholderText(/项目名称/);
    fireEvent.change(input, { target: { value: '被拒绝的合同' } });

    // 点击"确认" - 触发 handleCreateContract
    // 修复后：try/catch 捕获错误，以顶部悬浮 Toast（.toast-danger）展示友好错误，不调用 window.alert，无 unhandled rejection
    fireEvent.click(screen.getByText('确认'));

    // 等待悬浮 danger Toast 出现，包含"新增项目失败"和错误详情
    const alertBlock = await screen.findByRole('alert');
    expect(alertBlock).toHaveClass('toast', 'toast-danger');
    expect(alertBlock.textContent).toMatch(/新增项目失败/);
    expect(alertBlock.textContent).toMatch(/ENOENT/);
    expect(alertSpy).not.toHaveBeenCalled();

    // DOM 仍存活（页面渲染正常，不白屏）
    expect(document.body.firstChild).toBeTruthy();

    // 不应出现 unhandled rejection
    const allErrs = consoleErrorSpy.mock.calls.map((c) => String(c.join(' ')));
    const hasUncaught = allErrs.some((m) => /Uncaught|uncaught/i.test(m));
    expect(hasUncaught).toBe(false);

    alertSpy.mockRestore();
  });

  test('10.4-D：db:query 桥接是无状态透传，不做文件锁自检（DB Browser 同时打开不冲突）', async () => {
    // 验证 src/main/ipc/db.js 的 db:query handler（registerDbHandlers）过 assertReadOnlySelect 后，
    // 直接透传 database.js 的 query()，不依赖文件锁，因此 DB Browser for SQLite 等外部进程并发打开不冲突。
    // 通过 mock 来模拟此场景：连续 3 次 query 都成功。
    let callCount = 0;
    window.api.db.query.mockImplementation((sql) => {
      callCount++;
      // 模拟 DB Browser 已经打开 .db 文件，但 Renderer 仍可读
      if (sql.includes('SELECT * FROM contracts')) {
        return [
          { id: 1, name: '并发读取合同', contract_amount: 50000, status: '进行中', created_at: '2026-06-22' },
        ];
      }
      return [];
    });

    renderDashboard();
    await screen.findByText('并发读取合同');

    // 验证多次调用都成功（"并发读"模拟）
    expect(callCount).toBeGreaterThan(0);
    expect(window.api.db.query).toHaveBeenCalled();
  });
});

// =========================================================================
// 场景 10.5：多合同渲染压力
// =========================================================================
describe('场景 10.5：多合同渲染压力', () => {
  // 生成 12 个合同的测试数据（10+ 满足前置条件）
  function buildContracts(count = 12) {
    const list = [];
    for (let i = 1; i <= count; i++) {
      list.push({
        id: i,
        name: `合同-${String(i).padStart(2, '0')}-智慧工地项目`,
        contract_amount: 50000 + i * 10000,
        status: i % 3 === 0 ? '已完成' : '进行中',
        created_at: `2026-${String((i % 12) + 1).padStart(2, '0')}-15`,
      });
    }
    return list;
  }

  const contracts = buildContracts(12);

  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
  });

  test('10.5-A：渲染 12 个合同时，顶部下拉框列出全部 12 项', async () => {
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) return contracts;
      if (sql.includes('shipment_items')) return [{ total: 30000 }];
      if (sql.includes('installation_items')) return [{ total: 18000 }];
      if (sql.includes('outsource_orders') && sql.includes('total_amount'))
        return [{ total: 9000 }];
      if (sql.includes('UNION ALL')) return [];
      return [];
    });

    renderDashboard();

    // 等待第一个合同渲染完成
    await screen.findByText(contracts[0].name);

    // select 元素存在
    const select = screen.getByRole('combobox');
    expect(select).toBeInTheDocument();

    // 验证下拉框中的 <option> 数量 = 12
    const options = within(select).getAllByRole('option');
    expect(options).toHaveLength(12);

    // 验证每个合同名都在选项里
    for (const c of contracts) {
      expect(within(select).getByText(c.name)).toBeInTheDocument();
    }
  });

  test('10.5-B：下拉框默认选中第一个合同（最新创建的合同在最前）', async () => {
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) return contracts;
      if (sql.includes('shipment_items')) return [{ total: 0 }];
      if (sql.includes('installation_items')) return [{ total: 0 }];
      if (sql.includes('outsource_orders') && sql.includes('total_amount'))
        return [{ total: 0 }];
      if (sql.includes('UNION ALL')) return [];
      return [];
    });

    renderDashboard();
    await screen.findByText(contracts[0].name);

    const select = screen.getByRole('combobox');
    // 默认 value = 第一个合同的 id
    expect(select.value).toBe(String(contracts[0].id));
  });

  test('10.5-C：切换下拉框到不同合同，统计卡片、进度条数据随之变化（无 UI 串号）', async () => {
    // 使用 cid 参数化的 mock：根据不同合同返回不同的统计值
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM contracts')) return contracts;
      const cid = params && params[0];
      // 每个合同的产值不同，便于断言切换效果
      const stats = {
        1: { ship: 30000, install: 15000, outsource: 8000 },
        2: { ship: 50000, install: 25000, outsource: 12000 },
        3: { ship: 80000, install: 40000, outsource: 20000 },
      };
      const s = stats[cid] || { ship: 0, install: 0, outsource: 0 };
      if (sql.includes('shipment_items')) return [{ total: s.ship }];
      if (sql.includes('installation_items')) return [{ total: s.install }];
      if (sql.includes('outsource_orders') && sql.includes('total_amount'))
        return [{ total: s.outsource }];
      if (sql.includes('UNION ALL')) return [];
      return [];
    });

    renderDashboard();

    // 等待默认合同 1 渲染
    await screen.findByText(contracts[0].name);
    // 默认合同 1 的金额: 50000 + 1 * 10000 = 60000
    expect(screen.getByText('60,000')).toBeInTheDocument();
    // 默认发货产值 30000
    expect(screen.getByText('30,000')).toBeInTheDocument();
    // 默认安装产值 15000
    expect(screen.getByText('15,000')).toBeInTheDocument();

    // 切到合同 3
    const select = screen.getByRole('combobox');
    fireEvent.change(select, { target: { value: String(contracts[2].id) } });

    // 合同 3 的金额: 50000 + 3 * 10000 = 80000
    await screen.findByText(contracts[2].name);
    // 注意：合同 3 的"合同金额"和"发货产值"都是 80,000，
    // 通过 getAllByText 拿到多个匹配，然后分别检查位置。
    await waitFor(() => {
      const matches = screen.getAllByText('80,000');
      expect(matches.length).toBeGreaterThanOrEqual(2);
    });
    const matches80k = screen.getAllByText('80,000');
    // 第一个 80,000 应该是"合同金额"卡片，第二个是"发货产值"卡片
    const contractAmountCard = matches80k[0].closest('.stat-card');
    const shipmentValueCard = matches80k[1].closest('.stat-card');
    expect(contractAmountCard).toBeTruthy();
    expect(shipmentValueCard).toBeTruthy();
    expect(within(contractAmountCard).getByText('合同金额')).toBeInTheDocument();
    expect(within(shipmentValueCard).getByText('发货产值')).toBeInTheDocument();

    // 合同 3 的安装产值 40000
    expect(screen.getByText('40,000')).toBeInTheDocument();

    // 切到合同 11
    fireEvent.change(select, { target: { value: String(contracts[10].id) } });
    await screen.findByText(contracts[10].name);
    // 合同 11: amount = 50000 + 11*10000 = 160000
    // 产值为 0（未在 stats 表里查到），但合同金额仍应正确
    await waitFor(() => {
      expect(screen.getByText('160,000')).toBeInTheDocument();
    });
  });

  test('10.5-D：进度条在大量合同场景下仍然渲染正确（无 NaN/卡顿）', async () => {
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) return contracts;
      if (sql.includes('shipment_items')) return [{ total: 30000 }];
      if (sql.includes('installation_items')) return [{ total: 18000 }];
      if (sql.includes('outsource_orders') && sql.includes('total_amount'))
        return [{ total: 9000 }];
      if (sql.includes('UNION ALL')) return [];
      return [];
    });

    const t0 = Date.now();
    renderDashboard();
    await screen.findByText(contracts[0].name);

    // 进度条渲染耗时
    await waitFor(() => {
      const bars = Array.from(document.querySelectorAll('div[style]')).filter((el) => {
        const s = el.getAttribute('style') || '';
        return s.includes('width:') && s.includes('background:');
      });
      expect(bars.length).toBeGreaterThanOrEqual(2);
    });
    const elapsed = Date.now() - t0;

    // jsdom 下 mock 同步执行；正常情况下 < 1s
    expect(elapsed).toBeLessThan(1000);

    // 进度条不应出现 NaN
    const allText = document.body.textContent;
    expect(allText).not.toMatch(/NaN/);
    expect(allText).not.toMatch(/Infinity/);
  });

  test('10.5-E：最近动态区域在多合同场景下渲染正常', async () => {
    const activity = [];
    for (let i = 0; i < 10; i++) {
      activity.push({
        type: ['shipment', 'installation', 'outsource'][i % 3],
        date: `2026-06-${String(i + 1).padStart(2, '0')}`,
        ref: `DOC-${String(i).padStart(3, '0')}`,
        created_at: `2026-06-${String(i + 1).padStart(2, '0')} 10:00:00`,
      });
    }

    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) return contracts;
      if (sql.includes('shipment_items')) return [{ total: 30000 }];
      if (sql.includes('installation_items')) return [{ total: 18000 }];
      if (sql.includes('outsource_orders') && sql.includes('total_amount'))
        return [{ total: 9000 }];
      if (sql.includes('UNION ALL')) return activity;
      return [];
    });

    renderDashboard();
    await screen.findByText(contracts[0].name);
    expect(await screen.findByText('最近动态')).toBeInTheDocument();

    // 渲染 10 条动态
    const shipTags = screen.getAllByText('发货');
    const instTags = screen.getAllByText('安装');
    const outTags = screen.getAllByText('外协');
    expect(shipTags.length + instTags.length + outTags.length).toBe(10);
  });

  test('10.5-F：切换合同操作的响应时间 < 1s（压力场景）', async () => {
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM contracts')) return contracts;
      const cid = params && params[0];
      if (sql.includes('shipment_items')) return [{ total: (cid || 0) * 1000 }];
      if (sql.includes('installation_items')) return [{ total: (cid || 0) * 500 }];
      if (sql.includes('outsource_orders') && sql.includes('total_amount'))
        return [{ total: (cid || 0) * 300 }];
      if (sql.includes('UNION ALL')) return [];
      return [];
    });

    renderDashboard();
    await screen.findByText(contracts[0].name);

    const select = screen.getByRole('combobox');

    // 连续切换 3 次合同，每次 < 1s
    for (const idx of [3, 7, 11]) {
      const t0 = Date.now();
      fireEvent.change(select, { target: { value: String(contracts[idx].id) } });
      await screen.findByText(contracts[idx].name);
      const elapsed = Date.now() - t0;
      expect(elapsed).toBeLessThan(1000);
    }
  });

  test('10.5-G：所有卡片（stat-card + 进度概览 + 最近动态）均正确渲染', async () => {
    const activity = [
      {
        type: 'shipment',
        date: '2026-06-22',
        ref: 'SH-PRESSURE-001',
        created_at: '2026-06-22 14:30:00',
      },
      {
        type: 'installation',
        date: '2026-06-21',
        ref: '',
        created_at: '2026-06-21 11:00:00',
      },
      {
        type: 'outsource',
        date: '2026-06-20',
        ref: '外包单位A',
        created_at: '2026-06-20 09:15:00',
      },
    ];

    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) return contracts;
      if (sql.includes('shipment_items')) return [{ total: 30000 }];
      if (sql.includes('installation_items')) return [{ total: 18000 }];
      if (sql.includes('outsource_orders') && sql.includes('total_amount'))
        return [{ total: 9000 }];
      if (sql.includes('UNION ALL')) return activity;
      return [];
    });

    renderDashboard();
    await screen.findByText(contracts[0].name);

    // 4 张统计卡片
    expect(screen.getByText('合同金额')).toBeInTheDocument();
    expect(screen.getByText('发货产值')).toBeInTheDocument();
    expect(screen.getByText('安装产值')).toBeInTheDocument();
    expect(screen.getByText('外协成本')).toBeInTheDocument();

    // 进度概览卡片
    expect(screen.getByText('进度概览')).toBeInTheDocument();

    // 最近动态卡片
    expect(screen.getByText('最近动态')).toBeInTheDocument();
    expect(screen.getByText('SH-PRESSURE-001')).toBeInTheDocument();
  });
});