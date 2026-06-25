/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import ShipmentCard from '../../renderer/components/ShipmentCard';

describe('ShipmentCard', () => {
  const baseShipment = {
    id: 1,
    record_date: '2026-06-20',
    doc_no: 'SH-001',
    customer_confirmed: 0,
  };

  it('renders summary line with date, doc no, item count, total qty', () => {
    render(
      <ShipmentCard
        shipment={baseShipment}
        summary={{ itemCount: 3, totalQty: 12 }}
        onClick={() => {}}
      />
    );
    expect(screen.getByText('2026-06-20')).toBeInTheDocument();
    expect(screen.getByText('SH-001')).toBeInTheDocument();
    expect(screen.getByText(/3 项/)).toBeInTheDocument();
    expect(screen.getByText(/共 12 件/)).toBeInTheDocument();
  });

  it('shows "待确认" tag when customer_confirmed is 0', () => {
    render(
      <ShipmentCard shipment={baseShipment} summary={{ itemCount: 1, totalQty: 1 }} onClick={() => {}} />
    );
    expect(screen.getByText('待确认')).toBeInTheDocument();
  });

  it('shows "已确认" tag when customer_confirmed is 1', () => {
    render(
      <ShipmentCard
        shipment={{ ...baseShipment, customer_confirmed: 1 }}
        summary={{ itemCount: 1, totalQty: 1 }}
        onClick={() => {}}
      />
    );
    expect(screen.getByText('已确认')).toBeInTheDocument();
  });

  it('calls onClick with shipment id when card is clicked', () => {
    const handleClick = jest.fn();
    const { container } = render(
      <ShipmentCard
        shipment={baseShipment}
        summary={{ itemCount: 1, totalQty: 1 }}
        onClick={handleClick}
      />
    );
    fireEvent.click(container.firstChild);
    expect(handleClick).toHaveBeenCalledWith(1);
  });

  it('renders 请购单 export button', () => {
    render(
      <ShipmentCard
        shipment={baseShipment}
        summary={{ itemCount: 1, totalQty: 1 }}
        onClick={() => {}}
      />
    );
    expect(screen.getByText('📋 请购单')).toBeInTheDocument();
  });

  it('calls onExportRequisition when 请购单 button clicked', () => {
    const handleExport = jest.fn();
    render(
      <ShipmentCard
        shipment={baseShipment}
        summary={{ itemCount: 1, totalQty: 1 }}
        onClick={() => {}}
        onExportRequisition={handleExport}
      />
    );
    fireEvent.click(screen.getByText('📋 请购单'));
    expect(handleExport).toHaveBeenCalledWith(1);
  });

  it('请购单 button does NOT trigger card onClick (stopPropagation)', () => {
    const handleClick = jest.fn();
    render(
      <ShipmentCard
        shipment={baseShipment}
        summary={{ itemCount: 1, totalQty: 1 }}
        onClick={handleClick}
        onExportRequisition={() => {}}
      />
    );
    fireEvent.click(screen.getByText('📋 请购单'));
    expect(handleClick).not.toHaveBeenCalled();
  });
});
