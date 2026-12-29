/**
 * @jest-environment jsdom
 *
 * 外协弹窗「图片自动取自关联记录」（渲染层）
 *
 * 覆盖：
 *   · 弹窗内不再有图片上传控件（拖拽区 / 选择文件入口都没有）；
 *   · 选中一条关联记录 → 它的图片自动出现在图片区；
 *   · 选中多条 → 图片按记录顺序合并展示，同一文件去重；
 *   · 保存时把关联记录 id 一并交给主进程（图片由主进程复制）。
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import OutsourceTab from '../../renderer/components/OutsourceTab';

const INSTALLATIONS = [
  { id: 11, record_date: '2026-03-01', customer_confirmed: 1 },
  { id: 12, record_date: '2026-03-02', customer_confirmed: 0 },
];

/**
 * @param {object} imagesByInstall 每条安装记录下面的图片（file_path / original_name）
 */
function setupDb(imagesByInstall = {}) {
  window.api.db.query.mockReset();
  window.api.db.query.mockImplementation((sql, params) => {
    // ⚠️ 顺序要紧：选择器 SQL 里的 NOT EXISTS 子查询也含 'FROM outsource_orders'，
    //    所以要先判安装记录分支。
    if (sql.includes('FROM installations i')) return INSTALLATIONS;
    if (sql.includes('FROM outsource_orders')) return [];
    if (sql.includes('outsource_items WHERE')) return [];
    if (sql.includes('FROM installation_items ii')) return [{ name: '枪机', quantity: 2 }];
    if (sql.includes('FROM attachments')) {
      const id = params && params[0];
      return imagesByInstall[id] || [];
    }
    return [];
  });
}

/** 打开外协录入弹窗 */
async function openModal() {
  render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
  fireEvent.click(await screen.findByText(/^新增$/));
  await screen.findByText(/外协录入/);
}

/** 打开关联记录选择器并勾选给定日期的记录，最后点「确定」 */
async function pickRecords(dates) {
  fireEvent.click(screen.getByText('选择记录'));
  const picker = (await screen.findByText(/选择关联记录（可多选）/)).closest('.modal-content');
  for (const date of dates) {
    fireEvent.click(within(picker).getByText(date));
  }
  fireEvent.click(within(picker).getByRole('button', { name: '确认' }));
  await waitFor(() => expect(screen.queryByText(/选择关联记录（可多选）/)).toBeNull());
  return (await screen.findByText(/外协录入/)).closest('.modal-content');
}

describe('外协弹窗 · 图片来自关联记录（无上传控件）', () => {
  beforeEach(() => {
    window.api.outsource.create = jest.fn().mockResolvedValue({ id: 99 });
    window.api.outsource.update = jest.fn().mockResolvedValue({ id: 99 });
    setupDb({
      11: [
        { file_path: 'files/i11-1.jpg', original_name: '甲.jpg' },
        { file_path: 'files/i11-2.jpg', original_name: '乙.jpg' },
      ],
      12: [
        { file_path: 'files/i12-1.jpg', original_name: '丙.jpg' },
      ],
    });
  });

  test('弹窗里没有图片上传控件（拖拽区 / 选择文件）', async () => {
    await openModal();
    expect(screen.queryByTestId('outsource-image-drop-zone')).toBeNull();
    expect(screen.queryByText(/拖拽图片到此处/)).toBeNull();
    // 图片区仍在（说明位置）
    expect(screen.getByText('现场图片')).toBeInTheDocument();
  });

  test('未关联安装记录时提示「未关联安装记录」', async () => {
    await openModal();
    expect(screen.getByText('未关联安装记录')).toBeInTheDocument();
  });

  test('选中一条关联记录 → 它的图片自动出现', async () => {
    await openModal();
    const modal = await pickRecords(['2026-03-01']);
    await within(modal).findByAltText('甲.jpg');
    expect(within(modal).getByAltText('乙.jpg')).toBeInTheDocument();
    expect(within(modal).queryByAltText('丙.jpg')).toBeNull();
    // 图片是只读的（没有「移除」小叉）
    expect(within(modal).queryByRole('button', { name: /移除图片/ })).toBeNull();
  });

  test('选中多条 → 图片合并展示', async () => {
    await openModal();
    const modal = await pickRecords(['2026-03-01', '2026-03-02']);
    await within(modal).findByAltText('甲.jpg');
    expect(within(modal).getByAltText('乙.jpg')).toBeInTheDocument();
    expect(within(modal).getByAltText('丙.jpg')).toBeInTheDocument();
  });

  test('保存时把关联记录 id 交给主进程', async () => {
    await openModal();
    await pickRecords(['2026-03-01', '2026-03-02']);
    // v17 单位走 picker 选择（禁手输）
    window.api.outsourceUnit.list.mockResolvedValue([
      { id: 1, name: '华润安装', contact: '', phone: '', is_active: 1, referenced: false },
    ]);
    fireEvent.click(document.querySelector('.unit-trigger'));
    await screen.findByText('选择外协单位');
    fireEvent.click(document.querySelector('.unit-picker-modal tbody tr'));
    fireEvent.click(screen.getByRole('button', { name: '确认' }));
    // 补一行明细：先点网格单元格出现输入框再填（Excel 式单格编辑）
    fireEvent.click(document.querySelector('[data-cell="0:name"]'));
    fireEvent.change(document.querySelector('[data-cell-input="0:name"]'), { target: { value: '枪机安装' } });
    fireEvent.click(document.querySelector('[data-cell="0:quantity"]'));
    fireEvent.change(document.querySelector('[data-cell-input="0:quantity"]'), { target: { value: '2' } });

    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(window.api.outsource.create).toHaveBeenCalled());
    const payload = window.api.outsource.create.mock.calls[0][0];
    expect(payload.header.linkedRecordIds).toEqual([11, 12]);
    expect(payload.header.installationId).toBe(11);
  });
});

describe('外协弹窗 · 多条记录图片去重', () => {
  test('两条关联记录共用同一张图 → 只展示一次', async () => {
    setupDb({
      11: [{ file_path: 'files/same.jpg', original_name: '同.jpg' }],
      12: [{ file_path: 'files/same.jpg', original_name: '同.jpg' }],
    });
    await openModal();
    const modal = await pickRecords(['2026-03-01', '2026-03-02']);
    await within(modal).findByAltText('同.jpg');
    expect(within(modal).getAllByAltText('同.jpg')).toHaveLength(1);
  });
});
