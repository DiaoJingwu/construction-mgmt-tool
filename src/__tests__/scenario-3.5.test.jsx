/**
 * 场景 3.5 删除清单项
 *
 * 子步骤 A：点删除 → 在 confirm 弹窗点「确定」→ 清单为空；合同金额回到 0；Dashboard 同步
 * 子步骤 B：点删除 → 在 confirm 弹窗点「取消」→ 数据保留（M-8 取消路径）
 *
 * 成功判据：A 删除生效且联动更新；B 取消生效，列表不变
 *
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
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

const mockContractWithItem = {
  id: 1,
  name: '海怡英济项目',
  contract_amount: 1000,
  status: '进行中',
  created_at: '2026-06-22',
};

const mockSingleItem = [
  {
    id: 1,
    contract_id: 1,
    sort_order: 1,
    category: '监控',
    name: '200万POE枪机',
    spec: 'DS-2CD2T47',
    unit: '台',
    quantity: 10,
    unit_price: 100,
    total_price: 1000,
    is_supplement: 0,
    remark: '',
  },
];

// Substep A: Confirm path - deletion succeeds, list becomes empty, contract amount = 0
function setupConfirmMocks() {
  let currentItems = [...mockSingleItem];
  window.api.db.query.mockReset();
  window.api.db.run.mockReset();

  window.api.db.query.mockImplementation((sql, params) => {
    if (sql.includes('SELECT * FROM contracts')) return [mockContractWithItem];
    if (sql.includes('SELECT * FROM contract_items')) return currentItems;
    if (sql.includes('SUM(total_price)')) return [{ total: 0 }];
    if (sql.includes('shipment_items')) return [];
    if (sql.includes('installation_items')) return [];
    if (sql.includes('shipments ORDER BY')) return [];
    if (sql.includes('installations ORDER BY')) return [];
    if (sql.includes('outsource_orders')) return [];
    return [];
  });

  window.api.db.run.mockImplementation((sql, params) => {
    // After DELETE, the items array should be empty
    if (sql.includes('DELETE FROM contract_items')) {
      currentItems = [];
      return { changes: 1, lastInsertRowid: null };
    }
    return { changes: 1, lastInsertRowid: 1 };
  });
}

// Substep B: Cancel path - data retained
function setupCancelMocks() {
  window.api.db.query.mockReset();
  window.api.db.run.mockReset();

  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('SELECT * FROM contracts')) return [mockContractWithItem];
    if (sql.includes('SELECT * FROM contract_items')) return mockSingleItem;
    if (sql.includes('SUM(total_price)')) return [{ total: 1000 }];
    if (sql.includes('shipment_items')) return [];
    if (sql.includes('installation_items')) return [];
    if (sql.includes('shipments ORDER BY')) return [];
    if (sql.includes('installations ORDER BY')) return [];
    if (sql.includes('outsource_orders')) return [];
    return [];
  });

  window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 1 });
}

describe('场景 3.5 删除清单项', () => {
  afterEach(() => {
    cleanup();
  });

  /** 点删除 → 应用内确认弹窗点「确认删除」 */
  async function deleteAndConfirm() {
    fireEvent.click(screen.getByRole('button', { name: '删除' }));
    await global.clickConfirmDialog('确认删除');
  }

  /** 点删除 → 应用内确认弹窗点「取消」 */
  async function deleteAndCancel() {
    fireEvent.click(screen.getByRole('button', { name: '删除' }));
    await global.clickConfirmDialog('取消');
  }

  describe('子步骤 A：点删除 → 弹窗点「确定」', () => {
    beforeEach(setupConfirmMocks);

    test('A.1 点击删除按钮弹出应用内确认弹窗（含设备名）', async () => {
      renderContractDetail();
      // 等待清单项渲染
      await screen.findByText('200万POE枪机');

      // 点击删除按钮
      const deleteBtn = screen.getByRole('button', { name: '删除' });
      fireEvent.click(deleteBtn);

      // 应用内确认弹窗（不再是浏览器原生确认框）
      const box = await global.waitForConfirmDialog();
      expect(box.textContent).toContain('确定删除');
      expect(box.textContent).toContain('200万POE枪机');

      // 还没点「确认删除」→ 不该有任何 DELETE
      expect(window.api.db.run).not.toHaveBeenCalledWith(
        'DELETE FROM contract_items WHERE id = ?',
        expect.anything()
      );

    });

    test('A.2 确认弹窗点「确认删除」后调用 DELETE FROM contract_items', async () => {
      renderContractDetail();
      await screen.findByText('200万POE枪机');

      await deleteAndConfirm();

      await waitFor(() => {
        expect(window.api.db.run).toHaveBeenCalledWith(
          'DELETE FROM contract_items WHERE id = ?',
          [1]
        );
      });

    });

    test('A.3 删除后清单为空（显示「暂无清单项」）', async () => {
      renderContractDetail();
      await screen.findByText('200万POE枪机');

      await deleteAndConfirm();

      // 等待重新拉取数据完成（mock 中 contract_items 返回空）
      await waitFor(() => {
        expect(screen.getByText(/暂无清单项/)).toBeInTheDocument();
      });

      // 200万POE枪机 不再渲染
      expect(screen.queryByText('200万POE枪机')).not.toBeInTheDocument();

    });

    test('A.4 删除后调用 recalcContractAmount：UPDATE contracts SET contract_amount = 0', async () => {
      renderContractDetail();
      await screen.findByText('200万POE枪机');

      await deleteAndConfirm();

      // 验证 contract_amount 被更新为 0
      await waitFor(() => {
        expect(window.api.db.run).toHaveBeenCalledWith(
          'UPDATE contracts SET contract_amount = ? WHERE id = ?',
          [0, 1]
        );
      });

      // 验证 SUM 查询被调用
      await waitFor(() => {
        const allCalls = window.api.db.query.mock.calls;
        const sumCall = allCalls.find(
          (call) => call[0] && call[0].includes('SUM(total_price)')
        );
        expect(sumCall).toBeDefined();
      });

    });

    test('A.5 删除成功后合同金额合计行金额为 0', async () => {
      renderContractDetail();
      await screen.findByText('200万POE枪机');

      // 合计行当前显示 1,000 (因为 contract.contract_amount=1000)
      // 用 getAllByText 验证存在多条 1,000
      await screen.findByText('合同内小计 (普通 + 增补)');

      await deleteAndConfirm();

      // 重新加载后 list 为空，会显示 empty state，table 不再渲染
      // 在 empty state 出现后，不应再看到「合计」
      await waitFor(() => {
        expect(screen.getByText(/暂无清单项/)).toBeInTheDocument();
      });

      // 合计行标签不应再存在
      expect(screen.queryByText('合同内小计 (普通 + 增补)')).not.toBeInTheDocument();

    });
  });

  describe('子步骤 B：点删除 → 弹窗点「取消」', () => {
    beforeEach(setupCancelMocks);

    test('B.1 取消时应用内确认弹窗出现（含设备名）', async () => {
      renderContractDetail();
      await screen.findByText('200万POE枪机');

      fireEvent.click(screen.getByRole('button', { name: '删除' }));

      const box = await global.waitForConfirmDialog();
      expect(box.textContent).toContain('确定删除');
      expect(box.textContent).toContain('200万POE枪机');

    });

    test('B.2 取消时不应调用 DELETE FROM contract_items', async () => {
      renderContractDetail();
      await screen.findByText('200万POE枪机');

      await deleteAndCancel();

      // 等待并重试以确保没有 DELETE 调用
      await new Promise((r) => setTimeout(r, 50));

      // 不应调用任何 DELETE SQL
      const allRuns = window.api.db.run.mock.calls;
      const deleteCall = allRuns.find(
        (call) => call[0] && call[0].includes('DELETE FROM contract_items')
      );
      expect(deleteCall).toBeUndefined();

    });

    test('B.3 取消后清单项仍保留在表格中', async () => {
      renderContractDetail();
      await screen.findByText('200万POE枪机');

      await deleteAndCancel();

      // 等待一段时间确保不发生变化
      await new Promise((r) => setTimeout(r, 50));

      // 列表项仍在
      expect(screen.getByText('200万POE枪机')).toBeInTheDocument();
      // 不应显示「暂无清单项」
      expect(screen.queryByText(/暂无清单项/)).not.toBeInTheDocument();

    });

    test('B.4 取消后合同金额不变（仍为 1,000）', async () => {
      renderContractDetail();
      await screen.findByText('200万POE枪机');
      // 合计行的总价为 1,000
      await screen.findByText('合同内小计 (普通 + 增补)');

      await deleteAndCancel();

      await new Promise((r) => setTimeout(r, 50));

      // 1,000 仍在（合同金额不变）
      // 用 getAllByText 验证存在多条 1,000（item 行 + 合计行）
      const oneThousandCells = screen.getAllByText('1,000');
      expect(oneThousandCells.length).toBeGreaterThan(0);

      // 合计行还在
      expect(screen.getByText('合同内小计 (普通 + 增补)')).toBeInTheDocument();

      // 不应调用任何 UPDATE contracts SET contract_amount 的 SQL
      const allRuns = window.api.db.run.mock.calls;
      const updateCall = allRuns.find(
        (call) => call[0] && call[0].includes('UPDATE contracts SET contract_amount')
      );
      expect(updateCall).toBeUndefined();

    });
  });
});
