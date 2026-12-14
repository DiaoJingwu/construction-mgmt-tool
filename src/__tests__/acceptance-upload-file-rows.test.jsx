/**
 * @jest-environment jsdom
 *
 * 上传单弹窗「上传确认单文件」区（实机反馈后的新口径）：
 *   · 行末**没有**「×」移除按钮；
 *   · 标题行**没有**「N 个文件」计数（右边只剩「批量删除」按钮）；
 *   · 删「刚拖进来还没保存」的文件统一走「勾选 + 批量删除」——
 *     物理文件（data/files 下的副本）一并真删，不留孤儿；
 *   · 已入库附件的批量删除行为不变（附件行 + 物理文件都删）。
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AcceptanceUploadModal from '../../renderer/components/AcceptanceUploadModal';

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
  window.api.attachment.remove.mockResolvedValue({ changes: 1 });
  window.api.file.deleteFile.mockResolvedValue(true);
  // 拖入的文件由主进程导入 data/files → 返回相对路径
  window.api.file.importFiles.mockImplementation(async (entries) => ({
    files: (entries || []).map((e, i) => ({
      name: (e && e.name) || 'a.pdf',
      filePath: `files/new-${i}.pdf`,
      fileType: 'pdf',
      ext: '.pdf',
    })),
    failed: [],
  }));
  window.api.webUtils.getPathForFile.mockImplementation((f) => f?.path || 'C:/p/a.pdf');
});

function renderModal(props = {}) {
  return render(
    <AcceptanceUploadModal
      mode="create"
      contractId={1}
      sourceType="outsource"
      onClose={() => {}}
      onSaved={() => {}}
      {...props}
    />
  );
}

/** 往拖拽区丢一个文件，等它进待上传列表。 */
async function dropFile(name = 'a.pdf') {
  fireEvent.drop(screen.getByTestId('acc-drop-zone'), {
    dataTransfer: { files: [{ name, type: 'application/pdf', path: 'C:/p/a.pdf' }] },
  });
  await waitFor(() => expect(screen.getByText(name)).toBeInTheDocument());
}

test('新拖入的文件行末尾没有「×」移除按钮，标题行也没有文件计数', async () => {
  renderModal();
  await dropFile('a.pdf');

  // × 按钮下线
  expect(screen.queryByRole('button', { name: /移除文件/ })).toBeNull();
  expect(document.querySelector('.pending-upload-remove')).toBeNull();
  // 标题行的「N 个文件」计数下线
  expect(screen.queryByText(/个文件/)).toBeNull();
  // 其余元素保持：左侧复选框、文件名、「批量删除」按钮
  expect(screen.getByRole('checkbox', { name: '选择删除 a.pdf' })).toBeInTheDocument();
  expect(screen.getByText('a.pdf')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '批量删除' })).toBeInTheDocument();
});

test('删「刚拖进来还没保存」的文件：勾选 + 批量删除 → 物理文件一起删，文件行消失', async () => {
  renderModal();
  await dropFile('a.pdf');

  // 没勾选时「批量删除」置灰禁用
  const batchDelete = screen.getByRole('button', { name: '批量删除' });
  expect(batchDelete).toBeDisabled();

  // 勾选后可点
  fireEvent.click(screen.getByRole('checkbox', { name: '选择删除 a.pdf' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '批量删除' })).not.toBeDisabled());

  fireEvent.click(screen.getByRole('button', { name: '批量删除' }));

  // 文件行消失
  await waitFor(() => expect(screen.queryByText('a.pdf')).not.toBeInTheDocument());
  // 物理文件被真删（不留孤儿文件）
  expect(window.api.file.deleteFile).toHaveBeenCalledWith('files/new-0.pdf');
  // 新文件还没入库 → 不走附件行删除通道
  expect(window.api.attachment.remove).not.toHaveBeenCalled();
});

test('已入库附件的批量删除行为不变：附件行 + 物理文件都真删', async () => {
  window.api.acceptanceUpload.candidates.mockResolvedValue([]);
  renderModal({
    mode: 'edit',
    initial: {
      id: 9,
      upload_date: '2026-12-08',
      remark: '',
      record_ids: [5],
      attachments: [
        { id: 11, file_type: 'pdf', file_path: 'files/a.pdf', original_name: '到货确认单.pdf' },
      ],
    },
  });
  await screen.findByText('上传确认单文件');

  fireEvent.click(screen.getByRole('checkbox', { name: '选择删除 到货确认单.pdf' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '批量删除' })).not.toBeDisabled());
  fireEvent.click(screen.getByRole('button', { name: '批量删除' }));

  await waitFor(() => {
    expect(window.api.file.deleteFile).toHaveBeenCalledWith('files/a.pdf');
    expect(window.api.attachment.remove).toHaveBeenCalledWith({ id: 11 });
  });
  await waitFor(() => expect(screen.queryByText('到货确认单.pdf')).not.toBeInTheDocument());
  // 文件计数依然不再出现
  expect(screen.queryByText(/个文件/)).toBeNull();
});
