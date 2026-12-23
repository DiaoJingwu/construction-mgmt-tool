/**
 * @jest-environment jsdom
 *
 * 验收上传工作台：通用表格列表、只读抽屉、弹窗流程
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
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
    { id: 5, record_date: '2026-12-01', label: 'SH-001', remark: 'SH-001', item_count: 2, status_label: '待确认' },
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

test('列表没有附件列、没有「查看附件」按钮，点行打开抽屉', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByText('2026-12-08')).toBeInTheDocument());

  const table = screen.getByTestId('acceptance-table');
  const headers = Array.from(table.querySelectorAll('thead th')).map((th) => th.textContent);
  expect(headers).not.toContain('附件');
  expect(screen.queryByText('查看附件')).toBeNull();
  // 附件不在列表里渲染
  expect(document.querySelector('.record-attachments')).toBeNull();

  fireEvent.click(table.querySelectorAll('tbody tr')[0]);
  const drawer = await screen.findByText(/验收单详情/);
  const panel = drawer.closest('.record-drawer-panel');
  expect(within(panel).getByText('到货确认单.pdf')).toBeInTheDocument();
  expect(within(panel).getByText('扫描件.jpg')).toBeInTheDocument();
  // 抽屉只读：没有上传 / 删除入口
  expect(within(panel).queryByLabelText('上传附件')).toBeNull();
});

test('抽屉里附件：没有单个下载按钮；未勾选时「批量下载」禁用，勾选后可点', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByText('2026-12-08')).toBeInTheDocument());
  fireEvent.click(screen.getByTestId('acceptance-table').querySelectorAll('tbody tr')[0]);

  const panel = (await screen.findByText(/验收单详情/)).closest('.record-drawer-panel');

  // 单个下载按钮下线：改成点文件名预览
  expect(within(panel).queryByLabelText('下载 到货确认单.pdf')).toBeNull();
  expect(within(panel).getByRole('button', { name: '查看 到货确认单.pdf' })).toBeTruthy();
  expect(within(panel).getByRole('button', { name: '查看 扫描件.jpg' })).toBeTruthy();

  // 每条附件前面有复选框
  const boxes = panel.querySelectorAll('.record-attachment-chip input[type="checkbox"]');
  expect(boxes.length).toBe(2);

  // 未勾选时「批量下载」是禁用态
  expect(within(panel).getByRole('button', { name: /批量下载/ })).toBeDisabled();

  // 勾选一条后可点，并带上已选条数
  fireEvent.click(boxes[0]);
  await waitFor(() => expect(within(panel).getByRole('button', { name: /批量下载/ })).not.toBeDisabled());
  expect(within(panel).getByText(/批量下载 \(1\)/)).toBeInTheDocument();

  // 勾选复选框不触发预览
  expect(window.api.shell.openPath).not.toHaveBeenCalled();
});

test('抽屉附件区（紧凑列表行）：标题不带计数、点行预览、勾选不触发预览、批量下载按勾选走', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByText('2026-12-08')).toBeInTheDocument());
  fireEvent.click(screen.getByTestId('acceptance-table').querySelectorAll('tbody tr')[0]);

  const panel = (await screen.findByText(/验收单详情/)).closest('.record-drawer-panel');

  // 标题只留文字，不带括号计数
  expect(within(panel).getByText('附件')).toBeInTheDocument();
  expect(within(panel).queryByText(/附件 \(/)).toBeNull();

  // 未勾选时「批量下载」是禁用态
  expect(within(panel).getByRole('button', { name: /批量下载/ })).toBeDisabled();

  // 每条附件前面有复选框
  const boxes = panel.querySelectorAll('.record-attachment-chip input[type="checkbox"]');
  expect(boxes.length).toBe(2);

  // 点复选框只切换勾选，不触发预览
  fireEvent.click(boxes[0]);
  expect(window.api.shell.openPath).not.toHaveBeenCalled();
  await waitFor(() => expect(within(panel).getByRole('button', { name: /批量下载/ })).not.toBeDisabled());

  // 点文件名（整行）打开预览
  fireEvent.click(within(panel).getByRole('button', { name: '查看 到货确认单.pdf' }));
  await waitFor(() => expect(window.api.shell.openPath).toHaveBeenCalledWith('files/a.pdf'));

  // 勾选后「批量下载」把勾选的附件打成 zip 一次下载
  fireEvent.click(within(panel).getByRole('button', { name: /批量下载/ }));
  await waitFor(() => {
    expect(window.api.file.downloadZip).toHaveBeenCalledWith({
      entries: expect.arrayContaining([expect.objectContaining({ filePath: 'files/a.pdf' })]),
      defaultName: '验收单附件.zip',
    });
  });
});

test('表头有全选复选框，工具栏不再显示「已选 N 条」提示', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByText('2026-12-08')).toBeInTheDocument());
  const table = screen.getByTestId('acceptance-table');
  const head = table.querySelector('thead input[type="checkbox"]');
  expect(head).toBeTruthy();
  // 复选框列与表头全选保留，右上角的条数提示下线
  expect(screen.queryByText(/已选 \d+ 条/)).toBeNull();

  // 勾选一行 → 选择状态照常跟随（只是不再显示条数）
  const rowBox = table.querySelector('tbody input[type="checkbox"]');
  fireEvent.click(rowBox);
  await waitFor(() =>
    expect(table.querySelector('tbody input[type="checkbox"]').checked).toBe(true)
  );
  expect(screen.queryByText(/已选 \d+ 条/)).toBeNull();
});

test('抽屉里的附件可点击查看：图片进大图预览，非图片用系统默认程序打开', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByText('2026-12-08')).toBeInTheDocument());
  fireEvent.click(screen.getByTestId('acceptance-table').querySelectorAll('tbody tr')[0]);

  const panel = (await screen.findByText(/验收单详情/)).closest('.record-drawer-panel');

  // PDF（非图片）→ 交给系统默认程序打开（路径仍受 data 目录边界约束）
  fireEvent.click(within(panel).getByRole('button', { name: '查看 到货确认单.pdf' }));
  await waitFor(() => expect(window.api.shell.openPath).toHaveBeenCalledWith('files/a.pdf'));

  // 图片 → 应用内大图预览（原生 dialog）
  fireEvent.click(within(panel).getByRole('button', { name: '查看 扫描件.jpg' }));
  await waitFor(() => expect(screen.getByLabelText('图片预览')).toBeInTheDocument());
});

test('新建弹窗默认上传日期为当天', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByRole('button', { name: /新增验收上传单/ })).toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: /新增验收上传单/ }));
  const today = new Date().toISOString().slice(0, 10);
  await waitFor(() => expect(screen.getByDisplayValue(today)).toBeInTheDocument());
});

test('新建弹窗里能通过引用弹窗选关联记录', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByRole('button', { name: /新增验收上传单/ })).toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: /新增验收上传单/ }));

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

test('删除上传单走应用内二次确认弹窗：点「取消」不删', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByText('删除')).toBeInTheDocument());
  fireEvent.click(screen.getByText('删除'));

  // 应用内确认弹窗出现
  const box = await global.waitForConfirmDialog();
  expect(box.textContent).toContain('确定删除');
  expect(window.api.acceptanceUpload.remove).not.toHaveBeenCalled();

  await global.clickConfirmDialog('取消');
  expect(window.api.acceptanceUpload.remove).not.toHaveBeenCalled();
});

test('删除上传单点「确认删除」才真的删', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByText('删除')).toBeInTheDocument());
  fireEvent.click(screen.getByText('删除'));

  await global.clickConfirmDialog('确认删除');

  await waitFor(() => expect(window.api.acceptanceUpload.remove).toHaveBeenCalled());
});

test('抽屉展示单据全部内容（基本信息 + 关联记录条数 + 附件数）', async () => {
  render(<AcceptanceWorkbench contractId={1} sourceType="shipment" />);
  await waitFor(() => expect(screen.getByText('2026-12-08')).toBeInTheDocument());
  fireEvent.click(screen.getByTestId('acceptance-table').querySelectorAll('tbody tr')[0]);

  const panel = (await screen.findByText(/验收单详情/)).closest('.record-drawer-panel');
  expect(within(panel).getByText('上传日期')).toBeInTheDocument();
  expect(within(panel).getByText('关联金额')).toBeInTheDocument();
  expect(within(panel).getByText('关联日期')).toBeInTheDocument();
  expect(within(panel).getByText('备注')).toBeInTheDocument();
  // 关联记录条数（record_ids 有 2 条）
  expect(within(panel).getByText('关联记录')).toBeInTheDocument();
  expect(within(panel).getByText('2 条')).toBeInTheDocument();
  // 附件段带数量
  expect(within(panel).getByText('附件')).toBeInTheDocument();
});
