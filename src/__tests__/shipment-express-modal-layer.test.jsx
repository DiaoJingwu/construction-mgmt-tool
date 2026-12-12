/**
 * @jest-environment jsdom
 */
/**
 * 回归 · 现象1「回填快递单号弹窗压在发货详情弹窗后面，无法操作」
 *
 * 根因：astryx 批次 2 起「发货详情」改用原生 <dialog>（showModal → top layer），
 * 而「回填快递单号」仍是普通流里的 <div class="modal-overlay">：
 *   · top layer 的 <dialog> 永远绘制在普通流 z-index 之上 → 回填弹窗被盖住；
 *   · 更致命的是，原生模态 <dialog> 打开后**文档其余部分被标记为 inert**，
 *     而回填弹窗正是那个「其余部分」→ 它的复选框根本不参与命中测试，
 *     鼠标点下去落到详情弹窗上 → 表现为「选不了 / 点不动」。
 *
 * 修复：回填弹窗也走项目统一的 ui/Modal（astryx Dialog → 原生 <dialog>），
 *       进入 top layer 栈顶，且不再是 inert 区域。
 *
 * 断言（结构层锁定 top layer 的前提条件）：
 *   1) 回填弹窗的根节点是原生 <dialog>（top layer 元素），而不是 div；
 *   2) 它带 open 属性（已 showModal）；
 *   3) 它排在详情弹窗之后 → 在 top layer 栈里位于详情弹窗之上；
 *   4) 详情弹窗本身也仍是 <dialog>（保证本用例锁的是「两个都是顶层元素」）。
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import ShipmentsTab from '../../renderer/components/ShipmentsTab';

describe('回归 · 回填快递单号弹窗层级（top layer）', () => {
  const contractId = 1;
  const contractItems = [{ id: 1, name: '塔式起重机', spec: 'QTZ80', quantity: 10, is_supplement: 0 }];

  const setup = () => {
    jest.clearAllMocks();
    window.api.db.query.mockImplementation(async (sql) => {
      if (sql.startsWith('SELECT * FROM shipments')) {
        return [{ id: 1, record_date: '2026-12-08', remark: 'SF-2026-1208', customer_confirmed: 0 }];
      }
      if (sql.includes('FROM shipment_express')) return [];
      if (sql.includes('SUM(si.quantity) FROM shipment_items')) return [{ item_id: 1, total: 5 }];
      if (sql.includes('SUM(si2.quantity) FROM shipment_items si2')) {
        return [{ id: 1, item_id: 1, name: '塔式起重机', spec: 'QTZ80', unit: '台', contract_qty: 10, quantity: 2, cumulative: 2 }];
      }
      if (sql.includes('SELECT * FROM attachments')) return [];
      if (sql.includes('SELECT contact_phone')) return [{ contact_phone: '13812345678' }];
      return [];
    });
  };

  /** 打开发货详情 → 点「+ 添加运单」→ 返回两个弹窗的根节点 */
  const openExpressModal = async () => {
    render(<ShipmentsTab contractId={contractId} items={contractItems} onDataChange={jest.fn()} />);
    await waitFor(() => screen.getByText(/塔式起重机 ×2/));
    // 回填入口在列表操作列
    fireEvent.click(screen.getByRole('button', { name: '回填快递单' }));
    await waitFor(() => screen.getByText('关联货物（可多选）'));
  };

  it('回填弹窗是原生 <dialog>（top layer 元素），不是普通流 div', async () => {
    setup();
    await openExpressModal();

    const expressRoot = screen.getByText('关联货物（可多选）').closest('.modal-overlay');
    expect(expressRoot).not.toBeNull();
    expect(expressRoot.tagName).toBe('DIALOG');
    // showModal() 会置上 open 属性
    expect(expressRoot.hasAttribute('open')).toBe(true);
  });

  it('回填弹窗与只读抽屉都是顶层元素，且回填弹窗排在后面（位于其上）', async () => {
    setup();
    render(<ShipmentsTab contractId={contractId} items={contractItems} onDataChange={jest.fn()} />);
    await waitFor(() => screen.getByText(/塔式起重机 ×2/));
    // 先打开只读抽屉（原生 dialog，top layer）
    fireEvent.click(screen.getByText(/塔式起重机 ×2/));
    await waitFor(() => screen.getByText(/发货详情/));
    // 再从操作列打开回填弹窗
    fireEvent.click(screen.getByRole('button', { name: '回填快递单' }));
    await waitFor(() => screen.getByText('关联货物（可多选）'));

    const expressDialog = screen.getByText('关联货物（可多选）').closest('dialog.modal-overlay');
    const drawerDialog = document.querySelector('dialog.record-drawer-overlay');
    expect(expressDialog).toBeTruthy();
    expect(drawerDialog).toBeTruthy();
    // 两个都是顶层 <dialog>；后挂载的回填弹窗位于栈顶
    const dialogs = [...document.querySelectorAll('dialog')];
    expect(dialogs[dialogs.length - 1]).toBe(expressDialog);
  });
});
