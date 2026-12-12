/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import ShipmentsTab from '../../renderer/components/ShipmentsTab';

const setupMocks = (shipments = [], shipmentItems = {}) => {
  window.api.db.query.mockImplementation(async (sql, params) => {
    if (sql.startsWith('SELECT * FROM shipments')) return shipments;
    if (sql.includes('SELECT si.*, ci.name')) {
      const sid = params?.[0];
      return shipmentItems[sid] || [];
    }
    if (sql.includes('SUM(si.quantity) FROM shipment_items') && sql.includes('GROUP BY si.item_id')) {
      return [];
    }
    if (sql.includes('SUM(si2.quantity) FROM shipment_items si2')) {
      return [];
    }
    if (sql.includes('SELECT * FROM attachments')) return [];
    return [];
  });
  window.api.db.run.mockResolvedValue({ lastInsertRowid: 100, changes: 1 });
  window.api.file.selectFiles.mockResolvedValue([]);
  window.api.file.saveFile.mockResolvedValue('C:\\fake\\img.png');
  window.api.file.deleteFile.mockResolvedValue(true);
  window.api.shell.openPath.mockResolvedValue('');
  window.api.webUtils.getPathForFile.mockImplementation(f => f?.path || '');
};

describe('Scenario: 图片上传与删除', () => {
  const contractId = 1;
  const contractItems = [{ id: 1, name: '设备A', quantity: 5 }];

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('点击拖拽区触发文件选择并插入 attachments', async () => {
    setupMocks(
      [{ id: 1, record_date: '2026-06-20', remark: 'SH-001', customer_confirmed: 0 }],
      { 1: [{ id: 1, item_id: 1, name: '设备A', spec: '', unit: '台', contract_qty: 5, cumulative: 5, quantity: 5 }] }
    );
    window.api.file.selectFiles.mockResolvedValueOnce(['C:\\fake\\img1.png']);
    // 导入在主进程一次异步完成（授权 + 复制进 data/files），渲染层拿到相对路径
    window.api.file.importFiles.mockResolvedValueOnce({
      files: [{ name: 'img1.png', filePath: 'files/aaa.png', fileType: 'image' }],
      failed: [],
    });

    render(<ShipmentsTab contractId={contractId} items={contractItems} onDataChange={jest.fn()} />);
    await waitFor(() => screen.getByText('设备A ×5'));
    fireEvent.click(screen.getByText('设备A ×5'));
    await waitFor(() => screen.getByText('发货详情 · 2026-06-20 · SH-001'));

    // 上传入口已合并到拖拽区（单独的「+ 上传图片」按钮已移除），点击拖拽区等价
    fireEvent.click(screen.getByTestId('drop-zone'));
    await waitFor(() => {
      expect(window.api.db.run).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO attachments'),
        expect.arrayContaining(['shipment', 1, 'files/aaa.png', 'img1.png'])
      );
    });
  });

  it('拖拽图片到 drop zone 调用 onUploadImages 并过滤非图片', async () => {
    setupMocks(
      [{ id: 1, record_date: '2026-06-20', remark: 'SH-001', customer_confirmed: 0 }],
      { 1: [{ id: 1, item_id: 1, name: '设备A', spec: '', unit: '台', contract_qty: 5, cumulative: 5, quantity: 5 }] }
    );
    window.alert = jest.fn();

    render(<ShipmentsTab contractId={contractId} items={contractItems} onDataChange={jest.fn()} />);
    await waitFor(() => screen.getByText('设备A ×5'));
    fireEvent.click(screen.getByText('设备A ×5'));
    await waitFor(() => screen.getByText('发货详情 · 2026-06-20 · SH-001'));

    const dropZone = screen.getByTestId('drop-zone');
    const txtFile = { name: 'doc.txt', type: 'text/plain', path: '/p.txt' };
    fireEvent.drop(dropZone, { dataTransfer: { files: [txtFile] } });

    expect(window.alert).toHaveBeenCalledWith(
      expect.stringMatching(/请拖入有效的图片文件/)
    );
    expect(window.api.db.run).not.toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO attachments'),
      expect.anything()
    );
  });

  it('拖拽多张图片逐张处理（任一失败不影响其他）', async () => {
    setupMocks(
      [{ id: 1, record_date: '2026-06-20', remark: 'SH-001', customer_confirmed: 0 }],
      { 1: [{ id: 1, item_id: 1, name: '设备A', spec: '', unit: '台', contract_qty: 5, cumulative: 5, quantity: 5 }] }
    );
    // 主进程按文件逐个回报成败：两个成功、一个失败（失败原因要能被用户看到）
    window.api.file.importFiles.mockResolvedValueOnce({
      files: [
        { name: 'img1.png', filePath: 'files/img1.png', fileType: 'image' },
        { name: 'img3.png', filePath: 'files/img3.png', fileType: 'image' },
      ],
      failed: [{ name: 'img2.png', reason: '磁盘满' }],
    });
    window.alert = jest.fn();

    render(<ShipmentsTab contractId={contractId} items={contractItems} onDataChange={jest.fn()} />);
    await waitFor(() => screen.getByText('设备A ×5'));
    fireEvent.click(screen.getByText('设备A ×5'));
    await waitFor(() => screen.getByText('发货详情 · 2026-06-20 · SH-001'));

    const dropZone = screen.getByTestId('drop-zone');
    const files = [
      { name: 'img1.png', type: 'image/png', path: '/p1.png' },
      { name: 'img2.png', type: 'image/png', path: '/p2.png' },
      { name: 'img3.png', type: 'image/png', path: '/p3.png' },
    ];
    fireEvent.drop(dropZone, { dataTransfer: { files } });

    await waitFor(() => {
      expect(window.alert).toHaveBeenCalledWith(
        expect.stringMatching(/上传 img2.png 失败/)
      );
    });
    // 应该有两次成功的 INSERT（img1, img3）
    const insertCalls = window.api.db.run.mock.calls.filter(
      call => call[0].includes('INSERT INTO attachments')
    );
    expect(insertCalls.length).toBe(2);
  });

  it('点击缩略图删除按钮从 state 和 DB 删除', async () => {
    const imageAtt = { id: 50, file_type: 'image', file_path: '/p/img.png', original_name: 'img.png', source_id: 1 };
    setupMocks(
      [{ id: 1, record_date: '2026-06-20', remark: 'SH-001', customer_confirmed: 0 }],
      { 1: [{ id: 1, item_id: 1, name: '设备A', spec: '', unit: '台', contract_qty: 5, cumulative: 5, quantity: 5 }] }
    );
    window.api.db.query.mockImplementation(async (sql, params) => {
      if (sql.startsWith('SELECT * FROM shipments')) return [{ id: 1, record_date: '2026-06-20', remark: 'SH-001', customer_confirmed: 0 }];
      if (sql.includes('SELECT si.*, ci.name')) {
        const sid = params?.[0];
        if (sid === 1) return [{ id: 1, item_id: 1, name: '设备A', spec: '', unit: '台', contract_qty: 5, cumulative: 5, quantity: 5 }];
        return [];
      }
      if (sql.includes('SUM(si.quantity) FROM shipment_items') && sql.includes('GROUP BY si.item_id')) return [];
      if (sql.includes('SUM(si2.quantity) FROM shipment_items si2')) return [];
      if (sql.includes('SELECT * FROM attachments')) {
        if (params && params[0] === 1) return [imageAtt];
        return [];
      }
      return [];
    });
    window.confirm = jest.fn(() => true);

    render(<ShipmentsTab contractId={contractId} items={contractItems} onDataChange={jest.fn()} />);
    await waitFor(() => screen.getByText('设备A ×5'));
    fireEvent.click(screen.getByText('设备A ×5'));
    await waitFor(() => screen.getByText('发货详情 · 2026-06-20 · SH-001'));
    await waitFor(() => screen.getByTestId('thumbnail-50'));

    fireEvent.click(screen.getByTestId('thumb-delete-50'));
    await waitFor(() => {
      expect(window.api.db.run).toHaveBeenCalledWith(
        'DELETE FROM attachments WHERE id = ?',
        [50]
      );
    });
  });
});
