/**
 * @jest-environment jsdom
 */
/**
 * 回归 · 现象2「在回填单号里面选择不到对应的货物设备」
 *
 * 真实 App 复现（CDP + 真实鼠标事件，2026-12-11）：
 *   复选框存在、enabled=false? 否（enabled），候选行也确实渲染出来了，
 *   但鼠标点下去没反应 —— 因为它落在被模态 <dialog> 标记为 inert 的普通流里，
 *   根本不参与命中测试。把浮层移进 dialog 子树后，同样一次真实点击立刻
 *   checked=true、数量输入解锁 → 说明「选择」逻辑本身没问题，
 *   断点在**控件可达性**（浮层不在 top layer）。
 *
 * 本用例锁住两件事：
 *   1) 货物复选框位于顶层 <dialog> 之内（可达，不在 inert 的普通流里）；
 *   2) 复选框是项目统一的表格复选框控件（ui/Checkbox，带无障碍名称），
 *      点击后勾选生效、数量输入解锁、并进入保存载荷。
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import ShipmentsTab from '../../renderer/components/ShipmentsTab';

describe('回归 · 回填快递单号弹窗的货物选择', () => {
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
    window.api.express.create.mockResolvedValue({ id: 11, merged: false });
  };

  const openExpressModal = async () => {
    render(<ShipmentsTab contractId={contractId} items={contractItems} onDataChange={jest.fn()} />);
    await waitFor(() => screen.getByText(/塔式起重机 ×2/));
    fireEvent.click(screen.getByText(/塔式起重机 ×2/));
    await waitFor(() => screen.getByText('+ 添加运单'));
    fireEvent.click(screen.getByText('+ 添加运单'));
    await waitFor(() => screen.getByText('关联货物（可多选）'));
  };

  it('货物复选框位于顶层 <dialog> 内（可达），不是被 inert 的普通流浮层', async () => {
    setup();
    await openExpressModal();

    const box = screen.getByRole('checkbox', { name: '选择该行' });
    expect(box.closest('dialog.modal-overlay')).not.toBeNull();
    expect(box.closest('div.modal-overlay')).toBeNull();
  });

  it('勾选货物后：勾选生效、数量输入解锁、并进入保存载荷', async () => {
    setup();
    await openExpressModal();

    const box = screen.getByRole('checkbox', { name: '选择该行' });
    const qty = document.querySelector('.express-qty-input');
    expect(qty).not.toBeNull();
    expect(qty).toBeDisabled();

    fireEvent.click(box);
    await waitFor(() => expect(qty).not.toBeDisabled());
    expect(box).toBeChecked();

    fireEvent.change(screen.getByPlaceholderText('快递单号'), { target: { value: 'SF1234567890' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => expect(window.api.express.create).toHaveBeenCalled());
    const call = window.api.express.create.mock.calls[0][0];
    expect(call.expressNo).toBe('SF1234567890');
    expect(call.shipmentId).toBe(1);
    expect(call.items).toEqual([{ item_id: 1, quantity: 2 }]);
  });
});
