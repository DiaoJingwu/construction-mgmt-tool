/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import ShipmentsTab from '../../renderer/components/ShipmentsTab';

const setupMocks = (shipments = [], shipmentItems = {}) => {
  window.api.db.query.mockImplementation(async (sql, params) => {
    if (sql.startsWith('SELECT * FROM shipments')) return shipments;
    if (sql.includes('FROM contract_items WHERE id')) {
      return [{ id: 1, name: '设备A', spec: '', unit: '台', quantity: 5, unit_price: 100, total_price: 500 }];
    }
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

/**
 * 打开发货记录的「编辑发货」弹窗 —— 记录列表改版后，
 * 图片 / 附件的上传入口在新增/编辑弹窗里（详情抽屉只读）。
 */
async function openEditModal() {
  render(<ShipmentsTab contractId={1} items={[{ id: 1, name: '设备A', quantity: 5 }]} onDataChange={jest.fn()} />);
  await waitFor(() => screen.getByText('设备A ×5'));
  fireEvent.click(screen.getAllByRole('button', { name: '编辑' })[0]);
  await waitFor(() => screen.getByText(/编辑发货/));
  await waitFor(() => expect(screen.getByTestId('shipment-image-drop-zone')).toBeInTheDocument());
}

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

    await openEditModal();

    // 上传入口已合并到拖拽区（单独的「+ 上传图片」按钮已移除），点击拖拽区等价
    fireEvent.click(screen.getByTestId('shipment-image-drop-zone'));
    await waitFor(() => expect(screen.getByAltText('img1.png')).toBeInTheDocument());
    // 保存记录时把待上传文件挂成附件记录
    fireEvent.click(screen.getByRole('button', { name: /^(保存|更新)$/ }));
    await waitFor(() => {
      expect(window.api.db.run).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO attachments'),
        expect.arrayContaining(['shipment', 1, 'files/aaa.png', 'img1.png'])
      );
    });
  });

  it('待上传的图片可以单独移除（只清表单状态，不删已复制进 data 的文件）', async () => {
    setupMocks(
      [{ id: 1, record_date: '2026-06-20', remark: 'SH-001', customer_confirmed: 0 }],
      { 1: [{ id: 1, item_id: 1, name: '设备A', spec: '', unit: '台', contract_qty: 5, cumulative: 5, quantity: 5 }] }
    );
    window.api.file.selectFiles.mockResolvedValueOnce(['C:\\fake\\img1.png']);
    window.api.file.importFiles.mockResolvedValueOnce({
      files: [{ name: 'img1.png', filePath: 'files/aaa.png', fileType: 'image' }],
      failed: [],
    });

    await openEditModal();
    fireEvent.click(screen.getByTestId('shipment-image-drop-zone'));
    await waitFor(() => expect(screen.getByAltText('img1.png')).toBeInTheDocument());

    // 待上传项自带一个叉叉按钮
    const removeBtn = screen.getByRole('button', { name: '移除图片 img1.png' });
    expect(removeBtn).toBeTruthy();
    fireEvent.click(removeBtn);

    // 从表单里移除即可，不去删主进程已复制进 data 目录的文件
    await waitFor(() => expect(screen.queryByAltText('img1.png')).not.toBeInTheDocument());
    expect(window.api.file.deleteFile).not.toHaveBeenCalled();
  });

  it('拖拽图片到 drop zone 调用 onUploadImages 并过滤非图片', async () => {
    setupMocks(
      [{ id: 1, record_date: '2026-06-20', remark: 'SH-001', customer_confirmed: 0 }],
      { 1: [{ id: 1, item_id: 1, name: '设备A', spec: '', unit: '台', contract_qty: 5, cumulative: 5, quantity: 5 }] }
    );
    window.alert = jest.fn();

    await openEditModal();

    const dropZone = screen.getByTestId('shipment-image-drop-zone');
    const txtFile = { name: 'doc.txt', type: 'text/plain', path: '/p.txt' };
    fireEvent.drop(dropZone, { dataTransfer: { files: [txtFile] } });

    const err = await screen.findByRole('alert');
    expect(err).toHaveClass('alert-block', 'alert-block-danger');
    expect(err.textContent).toMatch(/请拖入有效的图片文件/);
    expect(window.alert).not.toHaveBeenCalled();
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

    await openEditModal();

    const dropZone = screen.getByTestId('shipment-image-drop-zone');
    const files = [
      { name: 'img1.png', type: 'image/png', path: '/p1.png' },
      { name: 'img2.png', type: 'image/png', path: '/p2.png' },
      { name: 'img3.png', type: 'image/png', path: '/p3.png' },
    ];
    fireEvent.drop(dropZone, { dataTransfer: { files } });

    await waitFor(() => {
      const err = screen.getByRole('alert');
      expect(err).toHaveClass('alert-block', 'alert-block-danger');
      expect(err.textContent).toMatch(/上传 img2.png 失败/);
      expect(err.textContent).toMatch(/磁盘满/);
    });
    expect(window.alert).not.toHaveBeenCalled();
    // 成功导入的两个文件进待上传队列，保存后各有一次 INSERT（img1, img3）
    await waitFor(() => expect(screen.getByAltText('img1.png')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /^(保存|更新)$/ }));
    await waitFor(() => {
      const insertCalls = window.api.db.run.mock.calls.filter(
        call => call[0].includes('INSERT INTO attachments')
      );
      expect(insertCalls.length).toBe(2);
    });
  });

  it('点击缩略图删除按钮从 state 和 DB 删除', async () => {
    const imageAtt = { id: 50, file_type: 'image', file_path: '/p/img.png', original_name: 'img.png', source_id: 1 };
    setupMocks(
      [{ id: 1, record_date: '2026-06-20', remark: 'SH-001', customer_confirmed: 0 }],
      { 1: [{ id: 1, item_id: 1, name: '设备A', spec: '', unit: '台', contract_qty: 5, cumulative: 5, quantity: 5 }] }
    );
    window.api.db.query.mockImplementation(async (sql, params) => {
      if (sql.startsWith('SELECT * FROM shipments')) return [{ id: 1, record_date: '2026-06-20', remark: 'SH-001', customer_confirmed: 0 }];
      if (sql.includes('FROM contract_items WHERE id')) {
        return [{ id: 1, name: '设备A', spec: '', unit: '台', quantity: 5, unit_price: 100, total_price: 500 }];
      }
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
    await openEditModal();
    // 已有图片在编辑弹窗里以缩略图方块显示，可以移除
    const modal = screen.getByText(/编辑发货/).closest('.modal-content');
    await waitFor(() => expect(within(modal).getByAltText('img.png')).toBeInTheDocument());

    fireEvent.click(within(modal).getByRole('button', { name: '移除图片 img.png' }));
    await waitFor(() => {
      expect(window.api.db.run).toHaveBeenCalledWith(
        'DELETE FROM attachments WHERE id = ?',
        [50]
      );
    });
    // ⚠️ 图片右上角叉叉：一点即移除，**不弹二次确认**
    expect(global.confirmDialogVisible()).toBe(false);
  });
});
