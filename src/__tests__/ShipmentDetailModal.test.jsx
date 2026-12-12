/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ShipmentDetailModal from '../../renderer/components/ShipmentDetailModal';

describe('ShipmentDetailModal', () => {
  const baseShipment = {
    id: 1,
    record_date: '2026-06-20',
    remark: 'SH-001',
    customer_confirmed: 0,
  };

  const baseItems = [
    { id: 1, name: '设备A', spec: '规格A', contract_qty: 10, cumulative: 5, quantity: 5 },
  ];

  const baseAttachments = [];

  const noop = () => {};

  it('renders modal with header showing date and doc no', () => {
    render(
      <ShipmentDetailModal
        shipment={baseShipment}
        items={baseItems}
        attachments={baseAttachments}
        onClose={noop}
        onDelete={noop}
        onUploadImages={noop}
        onDeleteImage={noop}
        onOpenFile={noop}
      />
    );
    expect(screen.getByText(/发货详情/)).toBeInTheDocument();
    expect(screen.getByText(/2026-06-20/)).toBeInTheDocument();
    expect(screen.getByText(/SH-001/)).toBeInTheDocument();
  });

  it('renders two sections: items and image gallery（确认单区已收敛到验收上传工作台）', () => {
    render(
      <ShipmentDetailModal
        shipment={baseShipment}
        items={baseItems}
        attachments={baseAttachments}
        onClose={noop}
        onDelete={noop}
        onUploadImages={noop}
        onDeleteImage={noop}
        onOpenFile={noop}
      />
    );
    expect(screen.getByText(/发货明细/)).toBeInTheDocument();
    expect(screen.getByText(/图片库/)).toBeInTheDocument();
    expect(screen.queryByText(/客户确认单/)).not.toBeInTheDocument();
    expect(screen.queryByText(/上传 PDF 确认/)).not.toBeInTheDocument();
  });

  it('renders items table with name, spec, contract_qty, cumulative, quantity columns', () => {
    render(
      <ShipmentDetailModal
        shipment={baseShipment}
        items={baseItems}
        attachments={baseAttachments}
        onClose={noop}
        onDelete={noop}
        onUploadImages={noop}
        onDeleteImage={noop}
        onOpenFile={noop}
      />
    );
    expect(screen.getByText('设备A')).toBeInTheDocument();
    expect(screen.getByText('规格A')).toBeInTheDocument();
    expect(screen.getByText('10')).toBeInTheDocument();
    expect(screen.getAllByText('5').length).toBeGreaterThanOrEqual(2);
  });

  it('calls onClose when close button is clicked', () => {
    const handleClose = jest.fn();
    render(
      <ShipmentDetailModal
        shipment={baseShipment}
        items={baseItems}
        attachments={baseAttachments}
        onClose={handleClose}
        onDelete={noop}
        onUploadImages={noop}
        onDeleteImage={noop}
        onOpenFile={noop}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: '✕' }));
    expect(handleClose).toHaveBeenCalledTimes(1);
  });

  describe('确认单区已移除', () => {
    it('即使记录上有 PDF 附件，弹窗里也不再出现确认单区', () => {
      const attachments = [{ id: 10, file_type: 'pdf', file_path: '/path/to/file.pdf', original_name: '确认单.pdf' }];
      render(
        <ShipmentDetailModal
          shipment={{ ...baseShipment, customer_confirmed: 1 }}
          items={baseItems}
          attachments={attachments}
          onClose={noop}
          onDelete={noop}
          onUploadImages={noop}
          onDeleteImage={noop}
          onOpenFile={noop}
        />
      );
      expect(screen.queryByText(/客户确认单/)).not.toBeInTheDocument();
      expect(screen.queryByText(/上传 PDF 确认/)).not.toBeInTheDocument();
      expect(screen.queryByText('重传')).not.toBeInTheDocument();
      expect(screen.queryByText(/确认单\.pdf/)).not.toBeInTheDocument();
    });
  });

  describe('Image gallery section', () => {
    const imageAttachments = [
      { id: 20, file_type: 'image', file_path: '/img/1.png', original_name: 'img1.png' },
      { id: 21, file_type: 'image', file_path: '/img/2.png', original_name: 'img2.png' },
    ];

    it('图片库提供可点击的拖拽上传区（不再有独立的上传按钮）', () => {
      render(
        <ShipmentDetailModal
          shipment={baseShipment}
          items={baseItems}
          attachments={baseAttachments}
          onClose={noop}
          onDelete={noop}
          onUploadImages={noop}
          onDeleteImage={noop}
          onOpenFile={noop}
        />
      );
      expect(screen.queryByText(/\+ 上传图片/)).not.toBeInTheDocument();
      expect(screen.getByTestId('drop-zone')).toHaveAttribute('role', 'button');
    });

    it('renders thumbnails for each image attachment', () => {
      render(
        <ShipmentDetailModal
          shipment={baseShipment}
          items={baseItems}
          attachments={imageAttachments}
          onClose={noop}
          onDelete={noop}
          onUploadImages={noop}
          onDeleteImage={noop}
          onOpenFile={noop}
        />
      );
      const thumbnails = document.querySelectorAll('[data-testid^="thumbnail-"]');
      expect(thumbnails.length).toBe(2);
    });

    it('calls onDeleteImage with attachment when thumbnail X clicked', () => {
      const handleDeleteImage = jest.fn();
      render(
        <ShipmentDetailModal
          shipment={baseShipment}
          items={baseItems}
          attachments={imageAttachments}
          onClose={noop}
          onDelete={noop}
          onUploadImages={noop}
          onDeleteImage={handleDeleteImage}
          onOpenFile={noop}
        />
      );
      const deleteBtns = document.querySelectorAll('[data-testid^="thumb-delete-"]');
      fireEvent.click(deleteBtns[0]);
      expect(handleDeleteImage).toHaveBeenCalledWith(imageAttachments[0]);
    });

    it('shows drag-drop hint text', () => {
      render(
        <ShipmentDetailModal
          shipment={baseShipment}
          items={baseItems}
          attachments={baseAttachments}
          onClose={noop}
          onDelete={noop}
          onUploadImages={noop}
          onDeleteImage={noop}
          onOpenFile={noop}
        />
      );
      expect(screen.getByText(/拖拽图片到此处或点击上传/)).toBeInTheDocument();
    });
  });

  describe('Image upload interactions', () => {
    beforeEach(() => {
      window.api.webUtils.getPathForFile.mockImplementation((f) => f?.path || '');
    });

    it('clicking 拖拽区 opens file picker and calls onUploadImages', async () => {
      window.api.file.selectFiles.mockResolvedValueOnce(['C:\\fake\\img.png']);
      const handleUploadImages = jest.fn();
      render(
        <ShipmentDetailModal
          shipment={baseShipment}
          items={baseItems}
          attachments={baseAttachments}
          onClose={noop}
          onDelete={noop}
          onUploadImages={handleUploadImages}
          onDeleteImage={noop}
          onOpenFile={noop}
        />
      );
      fireEvent.click(screen.getByTestId('drop-zone'));
      await waitFor(() => expect(handleUploadImages).toHaveBeenCalled());
      // 导入后交给上层的是 data/files 里的相对路径（主进程一次异步完成授权 + 复制）
      expect(handleUploadImages).toHaveBeenCalledWith([
        expect.objectContaining({ name: 'img.png', filePath: expect.stringMatching(/^files\//) }),
      ]);
    });

    it('drop event with image files calls onUploadImages with items', async () => {
      const handleUploadImages = jest.fn();
      render(
        <ShipmentDetailModal
          shipment={baseShipment}
          items={baseItems}
          attachments={baseAttachments}
          onClose={noop}
          onDelete={noop}
          onUploadImages={handleUploadImages}
          onDeleteImage={noop}
          onOpenFile={noop}
        />
      );
      const dropZone = screen.getByTestId('drop-zone');
      const file = { name: 'drop.png', type: 'image/png', path: '/path/drop.png' };
      const dataTransfer = { files: [file] };
      fireEvent.drop(dropZone, { dataTransfer });
      await waitFor(() => expect(handleUploadImages).toHaveBeenCalled());
      expect(handleUploadImages).toHaveBeenCalledWith([
        expect.objectContaining({ name: 'drop.png', filePath: expect.stringMatching(/^files\//) }),
      ]);
    });

    it('drop event filters out non-image files', () => {
      const handleUploadImages = jest.fn();
      window.alert = jest.fn();
      render(
        <ShipmentDetailModal
          shipment={baseShipment}
          items={baseItems}
          attachments={baseAttachments}
          onClose={noop}
          onDelete={noop}
          onUploadImages={handleUploadImages}
          onDeleteImage={noop}
          onOpenFile={noop}
        />
      );
      const dropZone = screen.getByTestId('drop-zone');
      const txtFile = { name: 'doc.txt', type: 'text/plain', path: '/p.txt' };
      fireEvent.drop(dropZone, { dataTransfer: { files: [txtFile] } });
      expect(window.alert).toHaveBeenCalledWith(expect.stringMatching(/请拖入有效的图片文件/));
      expect(handleUploadImages).not.toHaveBeenCalled();
    });

    it('drop event shows alert when no paths extracted (webUtils returns empty)', () => {
      window.api.webUtils.getPathForFile.mockReturnValueOnce('');
      const handleUploadImages = jest.fn();
      window.alert = jest.fn();
      render(
        <ShipmentDetailModal
          shipment={baseShipment}
          items={baseItems}
          attachments={baseAttachments}
          onClose={noop}
          onDelete={noop}
          onUploadImages={handleUploadImages}
          onDeleteImage={noop}
          onOpenFile={noop}
        />
      );
      const dropZone = screen.getByTestId('drop-zone');
      const file = { name: 'a.png', type: 'image/png', path: '' };
      fireEvent.drop(dropZone, { dataTransfer: { files: [file] } });
      expect(window.alert).toHaveBeenCalled();
      expect(handleUploadImages).not.toHaveBeenCalled();
    });
  });
});
