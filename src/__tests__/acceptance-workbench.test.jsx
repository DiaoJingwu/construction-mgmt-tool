/**
 * @jest-environment jsdom
 *
 * 验收上传工作台：列表列、弹窗流程、只读查看附件
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AcceptanceWorkbench from '../../renderer/components/AcceptanceWorkbench';

const uploads = [
  {
    id: 1,
    upload_date: '2026-12-08',
    remark: '海电望亭',
    total_amount: 128500,
    date_from: '2026-12-01',
    date_to: '2026-12-05',
    record_ids: [11, 12],
    attachments: [
      { id: 11, file_type: 'pdf', file_path: 'files/a.pdf', original_name: '到货确认单.pdf' },
      { id: 12, file_type: 'image', file_path: 'files/b.jpg', original_name: '扫描件.jpg' },
    ],
  },
];

beforeEach(() => {
  global.resetWriteMocks();
  window.api.acceptanceUpload.list.mockResolvedValue(uploads);
  window.api.acceptanceUpload.candidates.mockResolvedValue([
    { id: 5, record_date: '2026-12-01', label: 'SH-001', item_count: 2, status_label: '待确认' },
  ]);
  window.api.acceptanceUpload.create.mockResolvedValue({ id: 9 });
  window.api.acceptanceUpload.remove.mockResolvedValue({ changes: 1 });
  window.api.file.selectFiles.mockResolvedValue([]);
});

test('列表显示上传日期、关联金额、关联日期、备注', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByText('2026-12-08')).toBeInTheDocument());
  expect(screen.getByText('¥128,500.00')).toBeInTheDocument();
  expect(screen.getByText('2026-12-01~2026-12-05')).toBeInTheDocument();
  expect(screen.getByText('海电望亭')).toBeInTheDocument();
});

test('附件列只显示文件名与 +N 个，不放按钮', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByText(/到货确认单\.pdf/)).toBeInTheDocument());
  expect(screen.getByText(/\+1 个/)).toBeInTheDocument();
});

test('操作列有 查看附件 / 编辑 / 删除', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByText('2026-12-08')).toBeInTheDocument());
  expect(screen.getByText('查看附件')).toBeInTheDocument();
  expect(screen.getByText('编辑')).toBeInTheDocument();
  expect(screen.getByText('删除')).toBeInTheDocument();
});

test('点查看附件打开只读弹窗，列出全部附件', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByText('查看附件')).toBeInTheDocument());
  fireEvent.click(screen.getByText('查看附件'));
  await waitFor(() => expect(screen.getByText(/验收单附件/)).toBeInTheDocument());
  expect(screen.getByText('到货确认单.pdf')).toBeInTheDocument();
  expect(screen.getByText('扫描件.jpg')).toBeInTheDocument();
  // 只读弹窗里没有上传 / 删除入口
  expect(screen.queryByText('拖拽文件到此处，或点击选择')).not.toBeInTheDocument();
});

test('新建弹窗默认上传日期为当天', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByRole('button', { name: /新建验收上传单/ })).toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: /新建验收上传单/ }));
  const today = new Date().toISOString().slice(0, 10);
  await waitFor(() => expect(screen.getByDisplayValue(today)).toBeInTheDocument());
});

test('新建弹窗里能通过引用弹窗选关联记录', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByRole('button', { name: /新建验收上传单/ })).toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: /新建验收上传单/ }));

  await waitFor(() => expect(screen.getByRole('button', { name: /选择记录/ })).toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: /选择记录/ }));

  await waitFor(() => expect(screen.getByText('选择要关联的记录')).toBeInTheDocument());
  expect(screen.getByText('SH-001')).toBeInTheDocument();
});

test('空列表显示空状态', async () => {
  window.api.acceptanceUpload.list.mockResolvedValue([]);
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByText(/还没有上传单/)).toBeInTheDocument());
});

test('删除上传单走二次确认', async () => {
  const confirmSpy = jest.spyOn(window, 'confirm').mockReturnValue(false);
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByText('删除')).toBeInTheDocument());
  fireEvent.click(screen.getByText('删除'));
  expect(confirmSpy).toHaveBeenCalled();
  expect(window.api.acceptanceUpload.remove).not.toHaveBeenCalled();
  confirmSpy.mockRestore();
});
