/**
 * @jest-environment jsdom
 *
 * 验收上传单整页表单「上传确认单文件」区（2026-12-30 六表单重设计后口径）：
 *   · 行末**没有**「×」移除按钮；行内元信息=「上传时间 · 文件大小」（修③，不再显示文件类型）；
 *   · 区头**没有**「N 个文件」计数（右侧为「上传」+「批量删除」，修①撤批量下载）；
 *   · 删「刚拖进来还没保存」的文件走「勾选 + 批量删除 → 应用内确认（口径⑨）」——
 *     物理文件（data/files 下的副本）一并真删，不留孤儿；
 *   · 已入库附件的批量删除行为不变（附件行 + 物理文件都删）。
 * 另覆盖：新建态默认上传日期当天、「选择记录」仍走 picker 弹窗。
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import AcceptanceUploadFormPage from '../../renderer/pages/forms/AcceptanceUploadFormPage';

beforeEach(() => {
  global.resetWriteMocks();
  window.api.acceptanceUpload.candidates.mockResolvedValue([
    {
      id: 5,
      record_date: '2026-12-01',
      label: 'SH-001',
      remark: 'SH-001',
      item_count: 1,
      amount: 100,
      status_label: '待确认',
      items: [],
    },
  ]);
  window.api.acceptanceUpload.create.mockResolvedValue({ id: 9 });
  window.api.acceptanceUpload.update.mockResolvedValue({ id: 9 });
  window.api.acceptanceUpload.list.mockResolvedValue([]);
  window.api.attachment.remove.mockResolvedValue({ changes: 1 });
  window.api.file.deleteFile.mockResolvedValue(true);
  // 拖入的文件由主进程导入 data/files → 返回相对路径
  window.api.file.importFiles.mockImplementation(async (entries) => ({
    files: (entries || []).map((e, i) => ({
      name: (e && e.name) || 'a.pdf',
      filePath: `files/new-${i}.pdf`,
      fileType: 'pdf',
      ext: '.pdf',
      size: 1536, // 修③：主进程随件返回字节数（1.5KB → 「1.5 KB」）
    })),
    failed: [],
  }));
  window.api.webUtils.getPathForFile.mockImplementation((f) => f?.path || 'C:/p/a.pdf');
});

function renderPage(props = {}) {
  const onExit = jest.fn();
  const utils = render(
    <AcceptanceUploadFormPage
      contractId={1}
      sourceType="outsource"
      onExit={onExit}
      {...props}
    />
  );
  return { ...utils, onExit };
}

/** 往拖拽区丢一个文件，等它进待上传列表。 */
async function dropFile(name = 'a.pdf') {
  fireEvent.drop(screen.getByTestId('acc-drop-zone'), {
    dataTransfer: { files: [{ name, type: 'application/pdf', path: 'C:/p/a.pdf' }] },
  });
  await waitFor(() => expect(screen.getByText(name)).toBeInTheDocument());
}

test('新建态上传日期默认当天', async () => {
  renderPage();
  const today = new Date().toISOString().slice(0, 10);
  await waitFor(() => expect(screen.getByDisplayValue(today)).toBeInTheDocument());
});

test('点「选择记录」打开引用记录 picker（弹窗形态不变）', async () => {
  renderPage({ sourceType: 'shipment' });
  await waitFor(() => expect(screen.getByRole('button', { name: /选择记录/ })).toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: /选择记录/ }));

  await waitFor(() => expect(screen.getByText('选择要关联的记录')).toBeInTheDocument());
  expect(screen.getByText('SH-001')).toBeInTheDocument();
});

test('新拖入的文件行末尾没有「×」移除按钮，区头只有「上传」+「批量删除」（不加文件计数）', async () => {
  renderPage();
  await dropFile('a.pdf');

  // 修③：文件行元信息 = 上传时间 · 文件大小（不再显示文件类型）
  expect(screen.getByText(/\d{4}-\d{2}-\d{2} \d{2}:\d{2} · 1\.5 KB/)).toBeInTheDocument();
  // × 按钮下线
  expect(screen.queryByRole('button', { name: /移除文件/ })).toBeNull();
  expect(document.querySelector('.pending-upload-remove')).toBeNull();
  // 区头的「N 个文件」计数下线
  expect(screen.queryByText(/个文件/)).toBeNull();
  // 其余元素保持：左侧复选框、文件名、「上传」+「批量删除」按钮
  expect(screen.getByRole('checkbox', { name: '选择删除 a.pdf' })).toBeInTheDocument();
  expect(screen.getByText('a.pdf')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '批量删除' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '上传' })).toBeInTheDocument();
});

test('删「刚拖进来还没保存」的文件：勾选 + 批量删除 → 应用内确认后物理文件一起删，文件行消失', async () => {
  renderPage();
  await dropFile('a.pdf');

  // 没勾选时「批量删除」置灰禁用
  const batchDelete = screen.getByRole('button', { name: '批量删除' });
  expect(batchDelete).toBeDisabled();

  // 勾选后可点
  fireEvent.click(screen.getByRole('checkbox', { name: '选择删除 a.pdf' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '批量删除' })).not.toBeDisabled());

  fireEvent.click(screen.getByRole('button', { name: '批量删除' }));
  // 口径⑨（2026-12-30）：批量删除先弹应用内确认，「取消」不删（确认框内定位，页头另有同名钮）
  let dlg = screen.getByText('删除文件');
  fireEvent.click(within(dlg.closest('.modal-content')).getByRole('button', { name: '取消' }));
  expect(screen.getByText('a.pdf')).toBeInTheDocument();
  // 再走一遍，点「删除」才真删
  fireEvent.click(screen.getByRole('button', { name: '批量删除' }));
  dlg = screen.getByText('删除文件');
  fireEvent.click(within(dlg.closest('.modal-content')).getByRole('button', { name: '删除' }));

  // 文件行消失
  await waitFor(() => expect(screen.queryByText('a.pdf')).not.toBeInTheDocument());
  // 物理文件被真删（不留孤儿文件）
  expect(window.api.file.deleteFile).toHaveBeenCalledWith('files/new-0.pdf');
  // 新文件还没入库 → 不走附件行删除通道
  expect(window.api.attachment.remove).not.toHaveBeenCalled();
});

test('已入库附件的批量删除行为不变：附件行 + 物理文件都真删', async () => {
  window.api.acceptanceUpload.candidates.mockResolvedValue([]);
  window.api.acceptanceUpload.list.mockResolvedValue([
    {
      id: 9,
      upload_date: '2026-12-08',
      remark: '',
      record_ids: [5],
      attachments: [
        { id: 11, file_type: 'pdf', file_path: 'files/a.pdf', original_name: '到货确认单.pdf', created_at: '2026-12-08 10:20:33', size: 268451 },
      ],
    },
  ]);
  renderPage({ recordId: 9 });
  await screen.findByText('上传确认单文件');

  // 修③：已入库附件行显示「上传时间 · 文件大小」（B 取整、KB 及以上 1 位小数）
  expect(screen.getByText('2026-12-08 10:20 · 262.2 KB')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('checkbox', { name: '选择删除 到货确认单.pdf' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '批量删除' })).not.toBeDisabled());
  fireEvent.click(screen.getByRole('button', { name: '批量删除' }));
  // 口径⑨：应用内确认后才执行
  const dlg2 = screen.getByText('删除文件');
  fireEvent.click(within(dlg2.closest('.modal-content')).getByRole('button', { name: '删除' }));

  await waitFor(() => {
    expect(window.api.file.deleteFile).toHaveBeenCalledWith('files/a.pdf');
    expect(window.api.attachment.remove).toHaveBeenCalledWith({ id: 11 });
  });
  await waitFor(() => expect(screen.queryByText('到货确认单.pdf')).not.toBeInTheDocument());
  // 文件计数依然不再出现
  expect(screen.queryByText(/个文件/)).toBeNull();
});

test('编辑态：list 里找不到目标单据 → Toast 提醒并退出页面', async () => {
  window.api.acceptanceUpload.list.mockResolvedValue([]);
  const { onExit } = renderPage({ recordId: 999 });
  await waitFor(() => expect(onExit).toHaveBeenCalled());
});
