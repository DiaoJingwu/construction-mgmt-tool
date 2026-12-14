/**
 * @jest-environment jsdom
 *
 * 外协结算上传列表：新增施工金额 / 采购金额 / 实际结算金额三列（只在外协来源出现），
 * 抽屉基本信息同样补三行。
 */
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import AcceptanceWorkbench from '../../renderer/components/AcceptanceWorkbench';

const OUTSOURCE_UPLOADS = [
  {
    id: 1,
    upload_date: '2026-12-08',
    remark: '海电望亭',
    total_amount: 128500,
    date_from: '2026-12-01',
    date_to: '2026-12-05',
    record_ids: [11],
    construction_amount: 1000,
    purchase_amount: 500,
    attachments: [],
  },
];

function headersOf() {
  const table = screen.getByTestId('acceptance-table');
  return Array.from(table.querySelectorAll('thead th')).map((th) => th.textContent);
}

beforeEach(() => {
  global.resetWriteMocks();
  window.api.acceptanceUpload.list.mockResolvedValue(OUTSOURCE_UPLOADS);
  window.api.acceptanceUpload.candidates.mockResolvedValue([]);
});

test('外协来源：列表渲染出施工金额 / 采购金额 / 实际结算金额三列', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="outsource" />);
  await waitFor(() => expect(screen.getByText('2026-12-08')).toBeInTheDocument());

  const headers = headersOf();
  expect(headers).toContain('施工金额');
  expect(headers).toContain('采购金额');
  expect(headers).toContain('实际结算金额');
});

test('外协来源：实际结算金额 = 施工金额 + 采购金额', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="outsource" />);
  await waitFor(() => expect(screen.getByText('2026-12-08')).toBeInTheDocument());

  expect(screen.getByText('¥1,000.00')).toBeInTheDocument();
  expect(screen.getByText('¥500.00')).toBeInTheDocument();
  expect(screen.getByText('¥1,500.00')).toBeInTheDocument();
});

test('发货 / 安装来源：不出现这三个金额列', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByText('2026-12-08')).toBeInTheDocument());

  const headers = headersOf();
  expect(headers).not.toContain('施工金额');
  expect(headers).not.toContain('采购金额');
  expect(headers).not.toContain('实际结算金额');
  // 原有的列保持不变
  expect(headers).toContain('上传日期');
  expect(headers).toContain('关联金额');
  expect(headers).toContain('关联日期');
  expect(headers).toContain('备注');
});

test('外协来源抽屉：基本信息补施工金额 / 采购金额 / 实际结算金额三行', async () => {
  const { fireEvent } = require('@testing-library/react');
  render(<AcceptanceWorkbench contractId={1} sourceType="outsource" />);
  await waitFor(() => expect(screen.getByText('2026-12-08')).toBeInTheDocument());

  fireEvent.click(screen.getByTestId('acceptance-table').querySelectorAll('tbody tr')[0]);
  const drawer = await screen.findByText(/验收单详情/);
  const panel = drawer.closest('.record-drawer-panel');
  expect(panel.textContent).toContain('施工金额');
  expect(panel.textContent).toContain('采购金额');
  expect(panel.textContent).toContain('实际结算金额');
});
