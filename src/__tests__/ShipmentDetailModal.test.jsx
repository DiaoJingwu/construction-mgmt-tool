/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import ShipmentDetailModal from '../../renderer/components/ShipmentDetailModal';

describe('ShipmentDetailModal', () => {
  const baseShipment = {
    id: 1,
    record_date: '2026-06-20',
    doc_no: 'SH-001',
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
        onUploadPdf={noop}
        onDeletePdf={noop}
        onUploadImages={noop}
        onDeleteImage={noop}
        onOpenFile={noop}
      />
    );
    expect(screen.getByText(/发货详情/)).toBeInTheDocument();
    expect(screen.getByText(/2026-06-20/)).toBeInTheDocument();
    expect(screen.getByText(/SH-001/)).toBeInTheDocument();
  });

  it('renders three sections: items, PDF, image gallery', () => {
    render(
      <ShipmentDetailModal
        shipment={baseShipment}
        items={baseItems}
        attachments={baseAttachments}
        onClose={noop}
        onDelete={noop}
        onUploadPdf={noop}
        onDeletePdf={noop}
        onUploadImages={noop}
        onDeleteImage={noop}
        onOpenFile={noop}
      />
    );
    expect(screen.getByText(/发货明细/)).toBeInTheDocument();
    expect(screen.getByText(/客户确认单/)).toBeInTheDocument();
    expect(screen.getByText(/图片库/)).toBeInTheDocument();
  });

  it('renders items table with name, spec, contract_qty, cumulative, quantity columns', () => {
    render(
      <ShipmentDetailModal
        shipment={baseShipment}
        items={baseItems}
        attachments={baseAttachments}
        onClose={noop}
        onDelete={noop}
        onUploadPdf={noop}
        onDeletePdf={noop}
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
        onUploadPdf={noop}
        onDeletePdf={noop}
        onUploadImages={noop}
        onDeleteImage={noop}
        onOpenFile={noop}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: '✕' }));
    expect(handleClose).toHaveBeenCalledTimes(1);
  });

  describe('PDF section', () => {
    it('shows "上传 PDF 确认" button when no PDF uploaded', () => {
      render(
        <ShipmentDetailModal
          shipment={baseShipment}
          items={baseItems}
          attachments={baseAttachments}
          onClose={noop}
          onDelete={noop}
          onUploadPdf={noop}
          onDeletePdf={noop}
          onUploadImages={noop}
          onDeleteImage={noop}
          onOpenFile={noop}
        />
      );
      expect(screen.getByText(/上传 PDF 确认/)).toBeInTheDocument();
    });

    it('shows 查看/重传/删除 buttons when PDF is uploaded', () => {
      const attachments = [{ id: 10, file_type: 'pdf', file_path: '/path/to/file.pdf', original_name: '确认单.pdf' }];
      render(
        <ShipmentDetailModal
          shipment={{ ...baseShipment, customer_confirmed: 1 }}
          items={baseItems}
          attachments={attachments}
          onClose={noop}
          onDelete={noop}
          onUploadPdf={noop}
          onDeletePdf={noop}
          onUploadImages={noop}
          onDeleteImage={noop}
          onOpenFile={noop}
        />
      );
      expect(screen.getByText(/确认单.pdf/)).toBeInTheDocument();
      expect(screen.getByText('查看')).toBeInTheDocument();
      expect(screen.getByText('重传')).toBeInTheDocument();
      expect(screen.getByText('删除')).toBeInTheDocument();
    });

    it('calls onUploadPdf with shipment id when upload button clicked', () => {
      const handleUpload = jest.fn();
      render(
        <ShipmentDetailModal
          shipment={baseShipment}
          items={baseItems}
          attachments={baseAttachments}
          onClose={noop}
          onDelete={noop}
          onUploadPdf={handleUpload}
          onDeletePdf={noop}
          onUploadImages={noop}
          onDeleteImage={noop}
          onOpenFile={noop}
        />
      );
      fireEvent.click(screen.getByText(/上传 PDF 确认/));
      expect(handleUpload).toHaveBeenCalledWith(1);
    });

    it('calls onDeletePdf when PDF section 删除 button clicked', () => {
      const handleDelete = jest.fn();
      const pdfAtt = { id: 10, file_type: 'pdf', file_path: '/p.pdf', original_name: 'x.pdf' };
      render(
        <ShipmentDetailModal
          shipment={{ ...baseShipment, customer_confirmed: 1 }}
          items={baseItems}
          attachments={[pdfAtt]}
          onClose={noop}
          onDelete={noop}
          onUploadPdf={noop}
          onDeletePdf={handleDelete}
          onUploadImages={noop}
          onDeleteImage={noop}
          onOpenFile={noop}
        />
      );
      const deleteButtons = screen.queryAllByText('删除');
      fireEvent.click(deleteButtons[0]);
      expect(handleDelete).toHaveBeenCalledWith(pdfAtt);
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
          onUploadPdf={noop}
          onDeletePdf={noop}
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
          onUploadPdf={noop}
          onDeletePdf={noop}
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
          onUploadPdf={noop}
          onDeletePdf={noop}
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
          onUploadPdf={noop}
          onDeletePdf={noop}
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
          onUploadPdf={noop}
          onDeletePdf={noop}
          onUploadImages={handleUploadImages}
          onDeleteImage={noop}
          onOpenFile={noop}
        />
      );
      fireEvent.click(screen.getByTestId('drop-zone'));
      await new Promise(r => setTimeout(r, 0));
      expect(handleUploadImages).toHaveBeenCalledWith([{ name: 'img.png', path: 'C:\\fake\\img.png' }]);
    });

    it('drop event with image files calls onUploadImages with items', () => {
      const handleUploadImages = jest.fn();
      render(
        <ShipmentDetailModal
          shipment={baseShipment}
          items={baseItems}
          attachments={baseAttachments}
          onClose={noop}
          onDelete={noop}
          onUploadPdf={noop}
          onDeletePdf={noop}
          onUploadImages={handleUploadImages}
          onDeleteImage={noop}
          onOpenFile={noop}
        />
      );
      const dropZone = screen.getByTestId('drop-zone');
      const file = { name: 'drop.png', type: 'image/png', path: '/path/drop.png' };
      const dataTransfer = { files: [file] };
      fireEvent.drop(dropZone, { dataTransfer });
      expect(handleUploadImages).toHaveBeenCalledWith([{ name: 'drop.png', path: '/path/drop.png' }]);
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
          onUploadPdf={noop}
          onDeletePdf={noop}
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
          onUploadPdf={noop}
          onDeletePdf={noop}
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