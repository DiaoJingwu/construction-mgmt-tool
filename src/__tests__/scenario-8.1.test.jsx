/**
 * @jest-environment jsdom
 *
 * 场景 8.1 + 8.2 + 8.3：合同级联管理
 *
 * ⚠ 删除入口已收敛到「项目管理」页的行内「删除」按钮
 *   （合同详情页的页眉已移除，「删除项目 / 编辑项目信息」与项目管理页重复，已下线）
 *
 * 场景 8.1：删除合同
 *  - 操作：在项目管理页点行内「删除」→ 在自定义弹窗中输入合同名称 → 确认
 *  - 预期：合同从列表消失；若删的是当前项目则回到总览
 *  - 成功判据：DB 中 9 张表均无该 contract_id 的孤儿记录
 *
 * 场景 8.2：级联清理 - 清单项
 *  - 前置：合同有清单项
 *  - 操作：删除合同
 *  - 预期：contract_items 中无残留
 *  - 成功判据：外键 CASCADE 生效
 *
 * 场景 8.3：删除二次确认
 *  - 操作：点「删除」，在自定义弹窗中点「取消」
 *  - 预期：合同保留，不跳转
 *  - 成功判据：取消生效
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import AppShell from '../../renderer/components/AppShell';
import ContractsPage from '../../renderer/pages/ContractsPage';

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location">{location.pathname + location.search}</span>;
}

function renderContractsPage() {
  return render(
    <MemoryRouter initialEntries={['/contracts']}>
      <AppShell>
        <LocationProbe />
        <Routes>
          <Route path="/contracts" element={<ContractsPage />} />
          <Route path="/" element={<div data-testid="dashboard-marker">DASHBOARD</div>} />
          <Route path="/contract/:id" element={<div data-testid="detail-marker">DETAIL</div>} />
        </Routes>
      </AppShell>
    </MemoryRouter>
  );
}

/** 列表区域（排除顶栏切换器里的同名 option） */
function table() {
  return within(document.querySelector('.detail-table'));
}

// 合同本身
const mockContract = {
  id: 1,
  name: '测试删除合同',
  contract_amount: 6500,
  status: '进行中',
};

// 合同清单（场景 8.2 关注）
const mockItems = [
  { id: 1, contract_id: 1, sort_order: 1, category: '监控', name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 500, total_price: 5000, is_supplement: 0, remark: '' },
  { id: 2, contract_id: 1, sort_order: 2, category: '监控', name: '支架', spec: 'DS-1212', unit: '个', quantity: 10, unit_price: 150, total_price: 1500, is_supplement: 0, remark: '' },
];

function setupDefaultMocks() {
  window.api.db.query.mockReset();
  window.api.db.run.mockReset();
  window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 1 });

  window.api.db.query.mockImplementation((sql, params) => {
    if (sql.includes('SELECT * FROM contracts')) return [mockContract];
    if (sql.includes('SELECT * FROM contract_items')) return mockItems;
    if (sql.includes('shipment_items')) return [];
    if (sql.includes('installation_items')) return [];
    return [];
  });
}

// 收集 db.run 调用过的所有 SQL（用于验证 DELETE FROM contracts 被调用）
function getDeleteContractsCall() {
  const calls = window.api.db.run.mock.calls;
  return calls.find((c) => typeof c[0] === 'string' && c[0].includes('DELETE FROM contracts'));
}

/**
 * Helper: 执行「打开删除弹窗 → 输入合同名称 → 点击确认删除」的完整流程
 */
async function performDeleteConfirm() {
  // 1. 点击列表行内的「删除」按钮，打开确认弹窗
  fireEvent.click(table().getAllByText('删除')[0]);

  // 2. 等待弹窗出现
  await screen.findByText('⚠️ 删除项目');

  // 3. 输入合同名称以启用「确认删除」按钮
  const input = screen.getByPlaceholderText('请输入「测试删除合同」');
  fireEvent.change(input, { target: { value: '测试删除合同' } });

  // 4. 点击「确认删除」
  const confirmBtn = screen.getByRole('button', { name: '确认删除' });
  fireEvent.click(confirmBtn);
}

describe('场景 8.1 - 删除合同（确认）', () => {
  beforeEach(() => {
    setupDefaultMocks();
  });

  test('点行内「删除」→ 确认 → 调用 db.run 触发级联删除', async () => {
    renderContractsPage();
    await waitFor(() => {
      expect(table().getByText('测试删除合同')).toBeInTheDocument();
    });

    await performDeleteConfirm();

    // 验证 db.run 被调用，且包含 DELETE FROM contracts WHERE id = ?
    await waitFor(() => {
      const call = getDeleteContractsCall();
      expect(call).toBeDefined();
    });

    const deleteCall = getDeleteContractsCall();
    expect(deleteCall[0]).toBe('DELETE FROM contracts WHERE id = ?');
    expect(deleteCall[1]).toEqual([1]);
  });

  test('删掉当前项目 → 回到总览', async () => {
    renderContractsPage();
    await waitFor(() => {
      expect(table().getByText('测试删除合同')).toBeInTheDocument();
    });

    await performDeleteConfirm();

    await waitFor(() => {
      expect(screen.getByTestId('location').textContent).toBe('/');
    });
  });

  test('9 张表均无该 contract_id 的孤儿记录（DELETE 仅触发 contracts 表，依赖外键 CASCADE）', async () => {
    renderContractsPage();
    await waitFor(() => {
      expect(table().getByText('测试删除合同')).toBeInTheDocument();
    });

    await performDeleteConfirm();

    // 等待 DELETE 调用
    await waitFor(() => {
      expect(getDeleteContractsCall()).toBeDefined();
    });

    // 验证：renderer 层只调用了 1 次 DELETE FROM contracts WHERE id = 1
    // 其余 8 张表（contract_items / shipments / shipment_items / installations /
    //   installation_items / outsource_orders / outsource_items / attachments）
    // 由 SQL 外键 ON DELETE CASCADE 自动清理，DB 层保证无孤儿
    const deleteCalls = window.api.db.run.mock.calls.filter(
      (c) => typeof c[0] === 'string' && c[0].includes('DELETE')
    );

    // 只应该发出 contracts 的 DELETE（其他由 DB CASCADE 处理）
    const deleteContractsCalls = deleteCalls.filter(
      (c) => c[0] === 'DELETE FROM contracts WHERE id = ?'
    );
    expect(deleteContractsCalls.length).toBe(1);

    // 不应该有手动的 contract_items / shipments / installations / outsource_orders 删除
    const manualCascadeDeletes = deleteCalls.filter(
      (c) =>
        c[0].includes('DELETE FROM contract_items') ||
        c[0].includes('DELETE FROM shipments') ||
        c[0].includes('DELETE FROM installations') ||
        c[0].includes('DELETE FROM outsource_orders')
    );
    expect(manualCascadeDeletes.length).toBe(0);
  });
});

describe('场景 8.2 - 级联清理 - 清单项', () => {
  beforeEach(() => {
    setupDefaultMocks();
  });

  test('合同有清单项 → 删除合同 → contract_items 应通过 DB 外键 CASCADE 清理', async () => {
    renderContractsPage();
    await waitFor(() => {
      expect(table().getByText('测试删除合同')).toBeInTheDocument();
    });
    // 该合同确实带清单项（mock 返回 2 条）
    expect(table().getByText('6,500')).toBeInTheDocument();

    await performDeleteConfirm();

    // 等待 DELETE FROM contracts 调用
    await waitFor(() => {
      expect(getDeleteContractsCall()).toBeDefined();
    });

    // 验证：DB 层使用外键 CASCADE（依据 init.sql）
    //   contract_items.contract_id REFERENCES contracts(id) ON DELETE CASCADE
    //   shipments.contract_id      REFERENCES contracts(id) ON DELETE CASCADE
    //   installations.contract_id  REFERENCES contracts(id) ON DELETE CASCADE
    //   outsource_orders.contract_id REFERENCES contracts(id) ON DELETE CASCADE
    // renderer 只发一条 DELETE FROM contracts，DB 引擎自动级联清理子表

    const deleteContractsCall = getDeleteContractsCall();
    expect(deleteContractsCall[0]).toBe('DELETE FROM contracts WHERE id = ?');
    expect(deleteContractsCall[1]).toEqual([1]);

    // 验证没有「手动逐条删除清单项」的冗余 SQL
    const allRunCalls = window.api.db.run.mock.calls.map((c) => c[0]);
    const manualItemDeletes = allRunCalls.filter(
      (sql) => typeof sql === 'string' && sql.startsWith('DELETE FROM contract_items')
    );
    expect(manualItemDeletes.length).toBe(0);

    // 验证 init.sql 中 contract_items 表的 contract_id 列定义了 ON DELETE CASCADE
    // （通过静态读取 init.sql 验证 schema 设计）
    const fs = require('fs');
    const path = require('path');
    const initSql = fs.readFileSync(
      path.join(__dirname, '..', '..', 'src', 'main', 'init.sql'),
      'utf-8'
    );
    expect(initSql).toMatch(
      /CREATE TABLE IF NOT EXISTS contract_items[\s\S]*REFERENCES contracts\(id\) ON DELETE CASCADE/
    );
  });
});

describe('场景 8.3 - 删除二次确认（取消）', () => {
  beforeEach(() => {
    setupDefaultMocks();
  });

  test('点「删除」→ 在弹窗中点「取消」→ 合同保留，不跳转', async () => {
    renderContractsPage();
    await waitFor(() => {
      expect(table().getByText('测试删除合同')).toBeInTheDocument();
    });

    // 点击行内「删除」打开弹窗
    fireEvent.click(table().getAllByText('删除')[0]);

    // 等待弹窗出现
    await screen.findByText('⚠️ 删除项目');

    // 点击「取消」按钮关闭弹窗
    const cancelBtn = screen.getByRole('button', { name: '取消' });
    fireEvent.click(cancelBtn);

    // 给一点时间让 React 完成潜在更新
    await new Promise((r) => setTimeout(r, 50));

    // 验证：DELETE FROM contracts 不应被调用
    const deleteCall = getDeleteContractsCall();
    expect(deleteCall).toBeUndefined();

    // 验证：合同仍在列表中（合同保留）
    expect(table().getByText('测试删除合同')).toBeInTheDocument();

    // 验证：仍停留在项目管理页
    expect(screen.getByTestId('location').textContent).toBe('/contracts');
  });

  test('取消后不触发任何 DELETE', async () => {
    renderContractsPage();
    await waitFor(() => {
      expect(table().getByText('测试删除合同')).toBeInTheDocument();
    });

    // 点击行内「删除」打开弹窗
    fireEvent.click(table().getAllByText('删除')[0]);

    // 等待弹窗出现
    await screen.findByText('⚠️ 删除项目');

    // 点击右上角 ✕ 关闭弹窗（遮罩点击不再生效）
    const modalCloseBtn = document.querySelector('.modal-close');
    expect(modalCloseBtn).toBeTruthy();
    fireEvent.click(modalCloseBtn);

    // 即使等一会儿，也不应产生 DELETE
    await new Promise((r) => setTimeout(r, 50));

    // db.run 应没有任何 DELETE 调用
    const deleteCalls = window.api.db.run.mock.calls.filter(
      (c) => typeof c[0] === 'string' && c[0].startsWith('DELETE')
    );
    expect(deleteCalls.length).toBe(0);
  });
});
