/**
 * @jest-environment jsdom
 *
 * 场景 5.1 + 5.2：进入安装 Tab / 清单选择器 - 仅显示已发货
 *
 * 场景 5.1：切换到「安装记录」Tab
 *   - 操作：渲染 InstallationsTab（模拟切换 Tab 进入此视图）
 *   - 预期：空状态（暂无安装记录）或已有安装卡片
 *   - 成功判据：Tab 切换正常，组件无报错
 *
 * 场景 5.2：清单选择器 - 仅显示已发货
 *   - 前置条件：清单有 A、B 两项，仅 A 发货 30
 *   - 操作：进安装整页表单 → 点「从合同清单选择」（需求③：弹窗改整页表单）
 *   - 预期：选择器只列出 A，B 不可见
 *   - 成功判据：未发货项不出现
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import InstallationsTab from '../../renderer/components/InstallationsTab';
import InstallationFormPage from '../../renderer/pages/forms/InstallationFormPage';

// 清单 A、B 两项
const mockItems = [
  { id: 1, name: 'A设备', spec: 'A-spec', unit: '台', quantity: 10, unit_price: 100, total_price: 1000 },
  { id: 2, name: 'B设备', spec: 'B-spec', unit: '个', quantity: 10, unit_price: 50, total_price: 500 },
];

describe('场景 5.1 - 进入安装 Tab', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();
    // 默认：空安装记录
    window.api.db.query.mockReturnValue([]);
  });

  test('空状态：显示「暂无安装记录」和「记录安装」按钮', async () => {
    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);

    // 等待 useEffect 中 loadData 完成后渲染
    await waitFor(() => {
      expect(screen.getByText(/暂无安装记录/)).toBeInTheDocument();
    });

    // 工具栏有「记录安装」按钮
    const recordBtns = screen.getAllByText(/^新增$/);
    expect(recordBtns.length).toBeGreaterThan(0);
  });

  test('已有安装记录：显示安装卡片（含日期 + 待确认 tag）', async () => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM installations WHERE')) {
        return [
          { id: 100, contract_id: 1, record_date: '2026-06-15', customer_confirmed: 0, remark: '', created_at: '2026-06-15 10:00' },
        ];
      }
      if (sql.includes('FROM installation_items ii')) {
        return [
          { id: 1, installation_id: 100, item_id: 1, quantity: 5, remark: '1号楼', name: 'A设备', spec: 'A-spec', unit: '台' },
        ];
      }
      return [];
    });

    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);

    // 等待卡片渲染（日期出现说明有 card 渲染出来）
    await screen.findByText('2026-06-15');

    // 「暂无安装记录」不应出现
    expect(screen.queryByText(/暂无安装记录/)).not.toBeInTheDocument();

    // 记录行存在（表格行）
    const rows = document.querySelectorAll('.datatable tbody tr');
    expect(rows.length).toBeGreaterThan(0);

    // 卡片显示「待确认」tag，但操作按钮已移至详情弹窗
    expect(screen.getByText('待确认')).toBeInTheDocument();
    expect(screen.queryByText(/客户确认并上传PDF/)).toBeNull();
    // 列表操作列有「编辑 / 删除」，但确认入口仍只在校验上传工作台
    expect(screen.getAllByText('删除').length).toBeGreaterThan(0);

    // 点击卡片打开详情弹窗，弹窗内不再有确认单上传入口（已收敛到验收上传工作台）
    const card = screen.getByText('2026-06-15').closest('tr');
    fireEvent.click(card);
    await screen.findByText(/安装详情/);
    const drawer = document.querySelector('.record-drawer-panel');
    expect(drawer).toBeTruthy();
    expect(within(drawer).queryByText(/上传 PDF 确认/)).toBeNull();
    expect(within(drawer).getByText(/图片/)).toBeInTheDocument();
    // 抽屉只读：删除入口在列表操作列
    expect(within(drawer).queryByText(/删除安装记录/)).toBeNull();
  });

  // Bug E: loadData() 时序问题 — forEach(async ...) 不等待内部 await
  // 导致 setRecordItems(itemsMap) 以空 map 调用，recordItems[r.id] 为 undefined，
  // 卡片中「设备名 × 数量」明细行不显示。
  test('已有安装卡片时，明细行（A设备 × 5）必须显示', async () => {
    window.api.db.query.mockReset();
    // 模拟真实异步：installation_items 查询延迟 50ms 才返回，
    // 这会放大 forEach(async ...) 不 await 的竞态问题。
    window.api.db.query.mockImplementation(async (sql, params) => {
      if (sql.includes('FROM installations WHERE')) {
        return [
          { id: 100, contract_id: 1, record_date: '2026-06-15', customer_confirmed: 0, remark: '', created_at: '2026-06-15 10:00' },
        ];
      }
      if (sql.includes('FROM installation_items')) {
        await new Promise(r => setTimeout(r, 50));
        return [
          { id: 1, installation_id: 100, item_id: 1, quantity: 5, remark: '1号楼', name: 'A设备', spec: 'A-spec', unit: '台' },
        ];
      }
      return [];
    });

    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);

    // 等待日期出现
    await screen.findByText('2026-06-15');

    // 卡片只显示摘要（项数+件数），明细在详情弹窗中
    // 点击卡片打开详情弹窗
    const card = screen.getByText('2026-06-15').closest('tr');
    fireEvent.click(card);
    await screen.findByText(/安装详情/);

    // 详情弹窗的明细表中应显示 A设备 和数量 5
    const modal = document.querySelector('.record-drawer-panel');
    expect(modal).toBeTruthy();
    await waitFor(() => {
      expect(within(modal).getByText('A设备')).toBeInTheDocument();
    });
    // 本次安装数量 5
    const qtyCells = modal.querySelectorAll('td');
    const hasQty5 = Array.from(qtyCells).some(td => td.textContent.trim() === '5');
    expect(hasQty5).toBe(true);
  });
});

describe('场景 5.2 - 清单选择器仅显示已发货项', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.run.mockReset();

    window.api.db.query.mockImplementation((sql, params) => {
      // 1) 初始 installations 列表查询
      if (sql.includes('SELECT * FROM installations WHERE')) return [];
      // 2) installation_items（这里不会进入，因为 records 为空）
      if (sql.includes('FROM installation_items ii')) return [];
      // 3) openSelectItems 中：shipment_items 求和（按 item_id GROUP）
      if (sql.includes('shipment_items si') && sql.includes('SUM')) {
        // A 已发货 30，B 未发货
        return [{ item_id: 1, total: 30 }];
      }
      // 4) openSelectItems 中：installation_items 求和
      if (sql.includes('FROM installation_items ii')) {
        return [];
      }
      return [];
    });
  });

  test('整页表单点「从合同清单选择」后只列出 A，不列出 B', async () => {
    // 需求③（2026-12-30）：录入弹窗已改整页表单，直接挂表单主体
    render(<InstallationFormPage contractId={1} recordId={null} items={mockItems} onExit={() => {}} />);

    // 1) 表单页头出现
    await screen.findByText('安装录入');

    // 2) 点「从合同清单选择」打开选择器
    const selectBtn = await screen.findByRole('button', { name: '从合同清单选择' });
    fireEvent.click(selectBtn);

    // 3) 选择器打开后，标题应为「选择合同清单项（仅显示已发货设备）」
    await screen.findByText(/选择合同清单项/);

    // 5) 等待 shipment_items 聚合查询被触发，并让 React 完成状态更新
    await waitFor(() => {
      const shipmentCalls = window.api.db.query.mock.calls.filter(
        (call) => call[0] && call[0].includes('shipment_items si')
      );
      expect(shipmentCalls.length).toBeGreaterThan(0);
    });

    // 6) 定位选择器内的 table（页面上唯一的 modal-content，表头含"设备名称"+"已发货"+"已安装"）
    const tables = document.querySelectorAll('.modal-content table');
    let selectorTbody = null;
    for (const t of tables) {
      const ths = Array.from(t.querySelectorAll('thead th')).map((th) => th.textContent.trim());
      if (ths.includes('设备名称') && ths.includes('已发货') && ths.includes('已安装')) {
        selectorTbody = t.querySelector('tbody');
        break;
      }
    }
    expect(selectorTbody).toBeTruthy();

    const rows = Array.from(selectorTbody.querySelectorAll('tr'));
    // 选择器中应有 1 行（A）
    expect(rows.length).toBe(1);
    const names = rows.map((r) => r.textContent || '');
    expect(names.some((t) => t.includes('A设备'))).toBe(true);
    // 关键判据：B 不可见
    expect(names.some((t) => t.includes('B设备'))).toBe(false);

    // 7) 进一步用 queryByText 在整个 DOM 中验证 B 不出现
    expect(screen.queryByText('B设备')).not.toBeInTheDocument();

    // 8) 验证 shipment_items 聚合查询被调用，参数 contractId = 1
    const shipmentCalls = window.api.db.query.mock.calls.filter(
      (call) => call[0] && call[0].includes('shipment_items si')
    );
    expect(shipmentCalls.length).toBeGreaterThan(0);
    expect(shipmentCalls[0][1][0]).toBe(1);
  });
});
