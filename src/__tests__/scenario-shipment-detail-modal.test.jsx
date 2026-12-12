/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import ShipmentsTab from '../../renderer/components/ShipmentsTab';

describe('Scenario: 发货详情模态框', () => {
  const contractId = 1;
  const contractItems = [{ id: 1, name: '设备A', quantity: 10 }];

  beforeEach(() => {
    jest.clearAllMocks();
    window.api.db.query.mockImplementation(async (sql, params) => {
      if (sql.startsWith('SELECT * FROM shipments')) {
        return [{ id: 1, record_date: '2026-06-20', remark: 'SH-001', customer_confirmed: 0 }];
      }
      if (sql.includes('SUM(si.quantity) FROM shipment_items') && sql.includes('GROUP BY si.item_id')) {
        return [{ item_id: 1, total: 5 }];
      }
      if (sql.includes('SUM(si2.quantity) FROM shipment_items si2')) {
        return [{ id: 1, item_id: 1, name: '设备A', spec: 'X-100', unit: '台', contract_qty: 10, quantity: 5, cumulative: 5 }];
      }
      if (sql.includes('SELECT * FROM attachments')) return [];
      return [];
    });
    window.api.db.run.mockResolvedValue({ lastInsertRowid: 1, changes: 1 });
    window.api.file.deleteFile.mockResolvedValue(true);
    window.api.shell.openPath.mockResolvedValue('');
    window.api.webUtils.getPathForFile.mockImplementation(f => f?.path || '');
  });

  it('点击摘要卡片打开详情模态框', async () => {
    render(<ShipmentsTab contractId={contractId} items={contractItems} onDataChange={jest.fn()} />);
    await waitFor(() => screen.getByText('设备A ×5'));
    fireEvent.click(screen.getByText('设备A ×5'));
    await waitFor(() => {
      expect(screen.getByText('发货详情 · 2026-06-20 · SH-001')).toBeInTheDocument();
    });
  });

  it('只读抽屉渲染明细与图片分区，确认单区已移除', async () => {
    render(<ShipmentsTab contractId={contractId} items={contractItems} onDataChange={jest.fn()} />);
    await waitFor(() => screen.getByText('设备A ×5'));
    fireEvent.click(screen.getByText('设备A ×5'));
    await waitFor(() => screen.getByText('发货详情 · 2026-06-20 · SH-001'));
    const panel = screen.getByText('发货详情 · 2026-06-20 · SH-001').closest('.record-drawer-panel');
    expect(within(panel).getByText(/设备明细/)).toBeInTheDocument();
    expect(within(panel).getByText(/^图片/)).toBeInTheDocument();
    expect(screen.queryByText(/客户确认单/)).not.toBeInTheDocument();
    // 抽屉是只读的：没有编辑 / 删除 / 上传入口
    expect(panel).toBeTruthy();
    expect(within(panel).queryByText('删除发货记录')).toBeNull();
    expect(within(panel).queryByText('编辑')).toBeNull();
  });

  it('「关闭」按钮关闭抽屉', async () => {
    render(<ShipmentsTab contractId={contractId} items={contractItems} onDataChange={jest.fn()} />);
    await waitFor(() => screen.getByText('设备A ×5'));
    fireEvent.click(screen.getByText('设备A ×5'));
    await waitFor(() => screen.getByText('发货详情 · 2026-06-20 · SH-001'));
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    await waitFor(() => {
      expect(screen.queryByText('发货详情 · 2026-06-20 · SH-001')).not.toBeInTheDocument();
    });
  });

  it('列表操作列删除发货记录并刷新列表', async () => {
    window.confirm = jest.fn(() => true);
    const onDataChange = jest.fn().mockResolvedValue();

    render(<ShipmentsTab contractId={contractId} items={contractItems} onDataChange={onDataChange} />);
    await waitFor(() => screen.getByText('设备A ×5'));

    fireEvent.click(screen.getAllByRole('button', { name: '删除' })[0]);
    await waitFor(() => {
      expect(window.api.db.run).toHaveBeenCalledWith(
        'DELETE FROM shipments WHERE id = ?',
        [1]
      );
    });
  });
});
