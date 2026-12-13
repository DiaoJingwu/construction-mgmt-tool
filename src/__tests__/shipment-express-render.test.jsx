/**
 * @jest-environment jsdom
 */
/**
 * 渲染层 · 发货运单（快递单号）
 *
 * 覆盖：
 *  - 卡片显示运单摘要；详情弹窗渲染「快递与物流」区块与关联货物
 *  - 「添加运单」弹窗可勾选关联货物（一个单号对应多个货物 = 一对多）
 *  - 「查物流」调用 express:openTracking
 *  - 归档只读：隐藏添加/编辑/删除入口
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import ShipmentsTab from '../../renderer/components/ShipmentsTab';

describe('渲染层 · 发货运单（快递单号）', () => {
  const contractId = 1;
  const contractItems = [{ id: 1, name: '塔式起重机', spec: 'QTZ80', quantity: 10, is_supplement: 0 }];

  const setup = (opts = {}) => {
    jest.clearAllMocks();
    const {
      expressRows = [
        {
          id: 10, shipment_id: 1, express_no: 'SF1234567890', carrier: '顺丰', remark: '',
          item_id: 1, express_qty: 2, name: '塔式起重机', spec: 'QTZ80',
        },
        {
          id: 10, shipment_id: 1, express_no: 'SF1234567890', carrier: '顺丰', remark: '',
          item_id: 2, express_qty: 1, name: '混凝土输送泵', spec: 'HBT60',
        },
      ],
      shipments = [{ id: 1, record_date: '2026-12-08', remark: 'SF-2026-1208', customer_confirmed: 0 }],
    } = opts;

    window.api.db.query.mockImplementation(async (sql) => {
      if (sql.startsWith('SELECT * FROM shipments')) return shipments;
      if (sql.includes('FROM shipment_express')) return expressRows;
      if (sql.includes('SUM(si.quantity) FROM shipment_items')) return [{ item_id: 1, total: 5 }];
      if (sql.includes('SUM(si2.quantity) FROM shipment_items si2')) {
        return [{ id: 1, item_id: 1, name: '塔式起重机', spec: 'QTZ80', unit: '台', contract_qty: 10, quantity: 2, cumulative: 2 }];
      }
      if (sql.includes('SELECT * FROM attachments')) return [];
      if (sql.includes('SELECT contact_phone')) return [{ contact_phone: '13812345678' }];
      return [];
    });
    window.api.db.run.mockResolvedValue({ lastInsertRowid: 1, changes: 1 });
    window.api.express.create.mockResolvedValue({ id: 11, merged: false });
    window.api.express.update.mockResolvedValue({ changes: 1 });
    window.api.express.remove.mockResolvedValue({ changes: 1 });
    window.api.express.openTracking.mockResolvedValue({ url: 'https://www.kuaidi100.com/chaxun?nu=SF1234567890', phoneTail: '5678' });
  };

  it('运单列显示运单号本身（不再拼「X 个运单 ·」前缀）', async () => {
    setup();
    render(<ShipmentsTab contractId={contractId} items={contractItems} onDataChange={jest.fn()} />);
    await waitFor(() => screen.getByText(/SF1234567890/));
    // 第 5 轮：运单列去掉「X 个运单 ·」前缀
    expect(screen.queryByText(/个运单/)).not.toBeInTheDocument();
  });

  it('只读抽屉渲染「快递与物流」区块，并列出关联的多个货物', async () => {
    setup();
    render(<ShipmentsTab contractId={contractId} items={contractItems} onDataChange={jest.fn()} />);
    await waitFor(() => screen.getByText(/塔式起重机 ×2/));
    fireEvent.click(screen.getByText(/塔式起重机 ×2/));
    await waitFor(() => screen.getByText(/快递与物流/));
    // 一个运单对应两个货物 → 摘要里两个都在
    expect(screen.getByText('塔式起重机 ×2、混凝土输送泵 ×1')).toBeInTheDocument();
  });

  it('「回填快递单」弹窗可勾选关联货物并提交（一对多录入）', async () => {
    setup({ expressRows: [] });
    render(<ShipmentsTab contractId={contractId} items={contractItems} onDataChange={jest.fn()} />);
    await waitFor(() => screen.getByText(/塔式起重机 ×2/));
    // 回填入口在列表操作列
    fireEvent.click(screen.getByRole('button', { name: '回填快递单' }));
    await waitFor(() => screen.getByText('添加运单'));

    fireEvent.change(screen.getByPlaceholderText('快递单号'), { target: { value: 'SF1234567890' } });
    // 复选框要限定在回填弹窗内（页面列表也有复选框列）
    const modal = screen.getByText('关联货物（可多选）').closest('.modal-content');
    const boxes = within(modal).getAllByRole('checkbox');
    expect(boxes.length).toBeGreaterThan(0);
    fireEvent.click(boxes[0]);
    fireEvent.click(within(modal).getByRole('button', { name: '保存' }));

    await waitFor(() => {
      expect(window.api.express.create).toHaveBeenCalled();
    });
    const call = window.api.express.create.mock.calls[0][0];
    expect(call.expressNo).toBe('SF1234567890');
    expect(call.shipmentId).toBe(1);
    expect(call.items.length).toBeGreaterThan(0);
  });

  it('「查物流」调用 express:openTracking', async () => {
    setup();
    render(<ShipmentsTab contractId={contractId} items={contractItems} onDataChange={jest.fn()} />);
    await waitFor(() => screen.getByText(/塔式起重机 ×2/));
    fireEvent.click(screen.getByText(/塔式起重机 ×2/));
    await waitFor(() => screen.getByText('🔍 查物流'));
    fireEvent.click(screen.getByText('🔍 查物流'));
    await waitFor(() => {
      expect(window.api.express.openTracking).toHaveBeenCalledWith({ id: 10 });
    });
  });

  it('归档只读：隐藏回填快递单入口，抽屉仍可查物流', async () => {
    setup();
    render(<ShipmentsTab contractId={contractId} items={contractItems} onDataChange={jest.fn()} readOnly />);
    await waitFor(() => screen.getByText(/塔式起重机 ×2/));
    // 操作列没有回填入口
    expect(screen.queryByRole('button', { name: '回填快递单' })).toBeNull();
    fireEvent.click(screen.getByText(/塔式起重机 ×2/));
    await waitFor(() => screen.getByText(/快递与物流/));
    expect(screen.queryByText('+ 添加运单')).not.toBeInTheDocument();
    // 查物流是只读动作，归档项目仍保留
    expect(screen.getByText('🔍 查物流')).toBeInTheDocument();
  });

});