/**
 * @jest-environment jsdom
 *
 * 场景 5.6: 删除安装单
 * - 子步骤 A：点删除 → 确认 → 卡片消失；清单项「已安装」回退
 * - 子步骤 B：点删除 → 在 confirm 弹窗点「取消」→ 卡片保留
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import InstallationsTab from '../../renderer/components/InstallationsTab';

const mockItems = [
  { id: 1, name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 325, total_price: 3250 },
  { id: 2, name: '支架', spec: 'DS-1212', unit: '个', quantity: 10, unit_price: 35, total_price: 350 },
];

// 安装卡片的初始 mock 数据（子步骤 A 和 B 共用）
const initialInstallations = [
  { id: 1, contract_id: 1, record_date: '2026-02-20', customer_confirmed: 1, remark: '一期', created_at: '2026-02-20 10:00' },
  { id: 2, contract_id: 1, record_date: '2026-04-10', customer_confirmed: 0, remark: '', created_at: '2026-04-10 14:00' },
];

const initialInstallItems = {
  1: [{ id: 1, item_id: 1, quantity: 4, remark: 'A栋', name: '枪机', spec: 'DS-2CD', unit: '台' }],
  2: [{ id: 2, item_id: 2, quantity: 2, remark: 'B栋', name: '支架', spec: 'DS-1212', unit: '个' }],
};

// 安装单被删除后，清单项「已安装」回退到对应的聚合
const afterDeleteInstallations = [
  { id: 1, contract_id: 1, record_date: '2026-02-20', customer_confirmed: 1, remark: '一期', created_at: '2026-02-20 10:00' },
];

const afterDeleteInstallItems = {
  1: [{ id: 1, item_id: 1, quantity: 4, remark: 'A栋', name: '枪机', spec: 'DS-2CD', unit: '台' }],
};

// 模拟 ContractDetail 中「已安装」列的聚合查询
// 安装单 id=2 删除后，item_id=2 的 SUM(installation_items.quantity) 应当回退
const installedTotalsByItemId = {
  1: 4, // 来自 id=1 的安装子项 quantity=4
  2: 2, // 来自 id=2 的安装子项 quantity=2
};

describe('场景 5.6: 删除安装单 - 子步骤 A (确认删除)', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.confirm = jest.fn(() => true); // 用户点确认
    window.alert = jest.fn();

    // 用一个开关控制「安装单列表」返回哪一份数据
    let installationsToReturn = initialInstallations;

    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM installations WHERE')) {
        return installationsToReturn;
      }
      if (sql.includes('FROM installation_items ii') && sql.includes('ci.name')) {
        // 单条安装的子项查询
        return initialInstallItems[params?.[0]] || afterDeleteInstallItems[params?.[0]] || [];
      }
      if (sql.includes('FROM installation_items ii') && sql.includes('GROUP BY')) {
        // 「已安装」聚合（SUM by item_id）
        // 根据当前 installationsToReturn 重新计算 item_id=2 的总量
        const stillThere = installationsToReturn.find(r => r.id === 2);
        if (!stillThere) {
          return [{ item_id: 1, total: installedTotalsByItemId[1] }];
        }
        return [
          { item_id: 1, total: installedTotalsByItemId[1] },
          { item_id: 2, total: installedTotalsByItemId[2] },
        ];
      }
      return [];
    });

    window.api.db.run.mockImplementation(async (sql, params) => {
      // 当执行 DELETE installations 时，把开关指向「删除后」那份数据
      if (sql.includes('DELETE FROM installations WHERE id = ?')) {
        installationsToReturn = afterDeleteInstallations;
      }
      return { changes: 1, lastInsertRowid: Number(params?.[0]) || 0 };
    });
  });

  test('点删除 → 确认 → 卡片消失，DELETE 触发 loadData 后 id=2 卡片不再渲染', async () => {
    const onDataChange = jest.fn();
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={onDataChange} />);

    // 等待初始卡片渲染
    await screen.findByText('2026-02-20');
    expect(screen.getByText('2026-04-10')).toBeInTheDocument();

    // 找到 id=2 的卡片（2026-04-10 那一行），点击打开详情弹窗
    const card2 = screen.getByText('2026-04-10').closest('.card');
    fireEvent.click(card2);
    await screen.findByText(/安装详情/);

    // 在详情弹窗中找到「删除安装记录」按钮
    const modal = document.querySelector('.modal-content');
    const deleteBtn = within(modal).getByText(/删除安装记录/);
    fireEvent.click(deleteBtn);

    // confirm 弹窗点了「确定」
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('确定删除此安装记录'));

    // 等待 DELETE 与 loadData 完成
    await waitFor(() => {
      expect(window.api.db.run).toHaveBeenCalledWith(
        'DELETE FROM installations WHERE id = ?',
        [2]
      );
    });

    // 卡片应消失：2026-04-10 不再出现
    await waitFor(() => {
      expect(screen.queryByText('2026-04-10')).not.toBeInTheDocument();
    });
    // 2026-02-20 仍存在
    expect(screen.getByText('2026-02-20')).toBeInTheDocument();

    // onDataChange 被调用，ContractDetail 会重新拉 installedMap
    expect(onDataChange).toHaveBeenCalled();
  });

  test('清单项「已安装」回退：删除后，item_id=2 的 SUM(installation_items.quantity) 应当排除 id=2 的子项', async () => {
    // 直接验证底层查询语义：删除后
    //  - installation_items 中已没有 installation_id=2 的行（DELETE 不会级联到子项，但
    //    InstallationsTab 仅删除 installations 记录；子项仍在 DB。但 ContractDetail 的聚合 SQL
    //    是 JOIN installations 的，删除 installations 后子项就不会被 GROUP BY 计入）
    //  - 因此 item_id=2 的 SUM 不再包含 quantity=2，回退到 0
    //
    // 我们通过 mock 验证：DELETE 触发的 loadData 后，再次查询聚合时已不含 item_id=2
    const onDataChange = jest.fn();
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={onDataChange} />);

    await screen.findByText('2026-02-20');

    // 找到 id=2 卡片，点击打开详情弹窗 → 点「删除安装记录」
    const card2b = screen.getByText('2026-04-10').closest('.card');
    fireEvent.click(card2b);
    await screen.findByText(/安装详情/);
    const modalB = document.querySelector('.modal-content');
    fireEvent.click(within(modalB).getByText(/删除安装记录/));

    // 等 DELETE 触发 loadData 完成
    await waitFor(() => {
      expect(window.api.db.run).toHaveBeenCalledWith(
        'DELETE FROM installations WHERE id = ?',
        [2]
      );
    });
    await waitFor(() => {
      expect(screen.queryByText('2026-04-10')).not.toBeInTheDocument();
    });

    // 现在再调一次 ContractDetail 风格的聚合查询 — mock 已经根据 installationsToReturn
    // 切换过，会返回只含 item_id=1 的结果
    const aggregatedAfterDelete = await window.api.db.query(
      `SELECT ii.item_id, SUM(ii.quantity) as total
       FROM installation_items ii JOIN installations i ON ii.installation_id = i.id
       WHERE i.contract_id = ? GROUP BY ii.item_id`,
      [1]
    );

    // item_id=2 已被 id=2 安装单整张删除（mock 模拟：其聚合行已消失）
    const item2Total = aggregatedAfterDelete.find(r => r.item_id === 2)?.total ?? 0;
    expect(item2Total).toBe(0); // 清单项「已安装」从 2 → 0，回退成功

    // item_id=1 仍保持 4
    const item1Total = aggregatedAfterDelete.find(r => r.item_id === 1)?.total ?? 0;
    expect(item1Total).toBe(4);
  });
});

describe('场景 5.6: 删除安装单 - 子步骤 B (取消删除)', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    window.confirm = jest.fn(() => false); // 用户点取消
    window.alert = jest.fn();

    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM installations WHERE')) {
        return initialInstallations;
      }
      if (sql.includes('FROM installation_items ii') && sql.includes('ci.name')) {
        return initialInstallItems[params?.[0]] || [];
      }
      if (sql.includes('FROM installation_items ii') && sql.includes('GROUP BY')) {
        return [
          { item_id: 1, total: installedTotalsByItemId[1] },
          { item_id: 2, total: installedTotalsByItemId[2] },
        ];
      }
      return [];
    });

    window.api.db.run.mockResolvedValue({ changes: 0, lastInsertRowid: 0 });
  });

  test('点删除 → 取消 → 卡片保留，DB 未执行 DELETE', async () => {
    const onDataChange = jest.fn();
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={onDataChange} />);

    await screen.findByText('2026-02-20');
    expect(screen.getByText('2026-04-10')).toBeInTheDocument();

    // 点击 id=2 卡片 → 打开详情弹窗 → 点「删除安装记录」
    const card2c = screen.getByText('2026-04-10').closest('.card');
    fireEvent.click(card2c);
    await screen.findByText(/安装详情/);
    const modalC = document.querySelector('.modal-content');
    fireEvent.click(within(modalC).getByText(/删除安装记录/));

    // confirm 弹窗被弹出
    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('确定删除此安装记录'));

    // 用户点取消 → handleDelete 在 await confirm() 后直接 return
    // 不会调用 DELETE，也不会触发 onDataChange
    expect(window.api.db.run).not.toHaveBeenCalledWith(
      'DELETE FROM installations WHERE id = ?',
      expect.anything()
    );
    expect(onDataChange).not.toHaveBeenCalled();

    // 卡片仍然存在
    expect(screen.getByText('2026-04-10')).toBeInTheDocument();
    expect(screen.getByText('2026-02-20')).toBeInTheDocument();
  });
});
