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
    fireEvent.click(screen.getByText('关闭'));
    expect(handleClose).toHaveBeenCalledTimes(1);
  });
});