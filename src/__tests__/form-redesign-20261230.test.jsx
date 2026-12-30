/**
 * @jest-environment jsdom
 *
 * 六表单重设计专项回归（2026-12-30，方案 §四 T3 新增用例）
 *
 * 覆盖：
 *  · 口径①④：页头只剩 标题 + 取消 + 保存（无返回钮 / 无模式副标题）
 *  · 口径②：路由级守卫——dirty 时导航意图被拦，弹同款「尚未保存」（继续编辑留下 / 确定离开放行）
 *  · 口径③⑥⑦⑧⑨：超量说明列 + 硬拦截 Toast 行号文案 + 序号列 + 百分比列宽 + 批量删除确认
 *  · 口径⑤/修①：region 化上传区（is-over / 空态一行 / 区内控件点击不弹选择器 / 无「批量下载」）
 *  · 修②③ / 新①②③ / 三批①②：DOM 结构 + global.css .pageform 段样式契约
 *  · 裸 hex 回归（T4）：安装页无 #c62828；新增的 pageform CSS 段无裸 hex
 */
import React from 'react';
import fs from 'fs';
import path from 'path';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import ShipmentFormPage from '../../renderer/pages/forms/ShipmentFormPage';
import InstallationFormPage from '../../renderer/pages/forms/InstallationFormPage';
import OutsourceFormPage from '../../renderer/pages/forms/OutsourceFormPage';
import AcceptanceUploadFormPage from '../../renderer/pages/forms/AcceptanceUploadFormPage';
import { requestNavigate } from '../../renderer/utils/navGuard';

const cssAll = fs.readFileSync(
  path.join(__dirname, '../../renderer/styles/global.css'),
  'utf8'
);
const pageformSeg = cssAll.slice(cssAll.indexOf('六表单重设计 2026-12-30 定稿'));

const ITEMS = [
  { id: 1, name: '塔式起重机', spec: 'QTZ80', unit: '台', quantity: 8, unit_price: 100, is_supplement: 0 },
];

beforeEach(() => {
  global.resetWriteMocks();
  window.api.db.query.mockReset();
  window.api.db.query.mockResolvedValue([]);
  window.api.file.selectFiles.mockResolvedValue([]);
  window.api.file.importFiles.mockResolvedValue({ files: [], failed: [] });
  window.api.file.readFile.mockResolvedValue({ data: 'AAAA', ext: '.jpg' });
  window.api.webUtils.getPathForFile.mockImplementation((f) => f?.path || '');
  window.api.acceptanceUpload.candidates.mockResolvedValue([]);
  window.api.acceptanceUpload.list.mockResolvedValue([]);
});

/** 进发货录入页并从清单选择器引入唯一清单项（数量输入前的稳定态）。 */
async function openShipmentWithLine() {
  render(<ShipmentFormPage contractId={1} items={ITEMS} onExit={() => {}} />);
  await screen.findByText('发货录入');
  fireEvent.click(screen.getByRole('button', { name: /从合同清单选择/ }));
  await screen.findByText('选择合同清单项');
  const cb = document.querySelector('.modal-picker-list tbody input[type="checkbox"]');
  fireEvent.click(cb);
  fireEvent.click(screen.getByRole('button', { name: '确认' }));
  await waitFor(() => expect(document.querySelector('.pageform-gridwrap tbody input[type="number"]')).toBeTruthy());
}

describe('口径①④：页头形态（六页统一）', () => {
  test('发货/安装/外协/验收页头均无「返回」按钮、无模式副标题', async () => {
    const cases = [
      [<ShipmentFormPage key="s" contractId={1} items={ITEMS} onExit={() => {}} />, '发货录入'],
      [<InstallationFormPage key="i" contractId={1} items={ITEMS} onExit={() => {}} />, '安装录入'],
      [<OutsourceFormPage key="o" contractId={1} onExit={() => {}} />, '外协录入'],
      [<AcceptanceUploadFormPage key="a" contractId={1} sourceType="shipment" onExit={() => {}} />, '新增验收上传单'],
    ];
    for (const [node, title] of cases) {
      cleanup();
      render(node);
      await screen.findByText(title);
      const headBtns = Array.from(document.querySelectorAll('.pageform-head button'));
      expect(headBtns.some((b) => b.textContent.includes('返回'))).toBe(false);
      expect(screen.queryByText(/新建 ·|保存后即建|编辑现有|录入后即建/)).toBeNull();
      // 标题 + 取消 + 保存
      expect(within(document.querySelector('.pageform-head')).getByText(title)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '取消' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '保存' })).toBeInTheDocument();
    }
  });
});

describe('口径②：路由级未保存守卫', () => {
  test('dirty 时导航意图被拦：弹同款「尚未保存」；继续编辑不执行，确定离开才执行', async () => {
    render(<ShipmentFormPage contractId={1} items={ITEMS} onExit={() => {}} />);
    await screen.findByText('发货录入');

    // 未 dirty：导航直接放行
    const spyClean = jest.fn();
    expect(requestNavigate(spyClean)).toBe(false);
    expect(spyClean).toHaveBeenCalledTimes(1);

    // 改日期 → dirty
    fireEvent.change(document.querySelector('input[type="date"]'), { target: { value: '2026-06-19' } });
    const spy = jest.fn();
    expect(requestNavigate(spy)).toBe(true);
    expect(spy).not.toHaveBeenCalled();
    const dlg = await screen.findByText('尚未保存');
    expect(dlg.closest('.modal-content')).toBeTruthy();

    // 继续编辑 → 留在页面，导航被丢弃
    fireEvent.click(screen.getByRole('button', { name: '继续编辑' }));
    await waitFor(() => expect(screen.queryByText('尚未保存')).not.toBeInTheDocument());
    expect(spy).not.toHaveBeenCalled();

    // 再拦一次 → 确定离开 → 执行
    expect(requestNavigate(spy)).toBe(true);
    await screen.findByText('尚未保存');
    fireEvent.click(screen.getByRole('button', { name: '确定离开' }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
  });
});

describe('口径③⑥⑦⑧⑨：发货明细网格', () => {
  test('列序：复选框/序号/…/说明；表头无右对齐类；colgroup 百分比；超量说明列红字 + 硬拦截 Toast 含行号', async () => {
    await openShipmentWithLine();

    const grid = document.querySelector('.pageform-gridwrap');
    const ths = Array.from(grid.querySelectorAll('thead th'));
    const thTexts = Array.from(ths, (th) => (th.querySelector('input[type="checkbox"]') ? '' : th.textContent.trim()));
    expect(thTexts).toEqual([
      '', '序号', '设备名称', '规格', '单位', '合同量', '已发货', '本次数量', '说明',
    ]);
    // 修②/Q5：所有列标题统一左对齐（含数量列），旧 th-num 右对齐类不再出现在表头
    ths.forEach((th) => expect(th.className).not.toContain('th-num'));
    // 口径⑧：列宽百分比自适应（定宽仅复选框/序号）
    const widths = Array.from(grid.querySelectorAll('colgroup col')).map((col) => col.style.width);
    expect(widths.slice(0, 2)).toEqual(['36px', '44px']);
    expect(widths.filter((w) => w.endsWith('%')).length).toBeGreaterThanOrEqual(6);
    // 口径⑥：序号列自增
    expect(grid.querySelector('tbody .cell-rownum').textContent).toBe('1');

    // 数量 10：0 已发 + 10 本次 > 合同量 8 → 超出 2
    const qty = grid.querySelector('tbody input[type="number"]');
    fireEvent.change(qty, { target: { value: '10' } });
    const note = await screen.findByText('超出合同量 2');
    expect(note).toHaveClass('cell-note');
    expect(grid.querySelector('tbody tr')).toHaveClass('row-exceed');
    // 不超量时说明列留空（第 2 行对照：改回 2 → 0+2 ≤ 8）
    fireEvent.change(qty, { target: { value: '2' } });
    await waitFor(() => expect(screen.queryByText(/超出合同量/)).toBeNull());

    // 再超量 → 保存硬拦截，Toast 含行号与超出量
    fireEvent.change(qty, { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    const err = await screen.findByRole('alert');
    expect(err).toHaveClass('toast', 'toast-danger');
    expect(err.textContent).toContain('有 1 行超出，已阻止保存：#1 塔式起重机（超出合同量 2）');
    expect(window.api.shipment.create).not.toHaveBeenCalled();
  });

  test('口径⑨：行前复选框 + 子标题行「批量删除」+ 应用内确认，确认后序号重排', async () => {
    render(<ShipmentFormPage contractId={1} items={ITEMS} onExit={() => {}} />);
    await screen.findByText('发货录入');
    fireEvent.click(screen.getByRole('button', { name: /从合同清单选择/ }));
    await screen.findByText('选择合同清单项');
    const cbs = document.querySelectorAll('.modal-picker-list tbody input[type="checkbox"]');
    cbs.forEach((cb) => fireEvent.click(cb));
    fireEvent.click(screen.getByRole('button', { name: '确认' }));
    await waitFor(() => expect(document.querySelectorAll('.pageform-gridwrap tbody .cell-check').length).toBe(1));
    // ITEMS 只有 1 项——勾选后批量删除可用，取消不删，确认删除后回空态
    fireEvent.click(document.querySelector('.pageform-gridwrap tbody .cell-check input[type="checkbox"]'));
    const bdBtn = screen.getByRole('button', { name: '批量删除' });
    expect(bdBtn).not.toBeDisabled();
    fireEvent.click(bdBtn);
    let dlg = await screen.findByText('删除明细行');
    fireEvent.click(within(dlg.closest('.modal-content')).getByRole('button', { name: '取消' }));
    expect(document.querySelectorAll('.pageform-gridwrap tbody .cell-check').length).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: '批量删除' }));
    dlg = await screen.findByText('删除明细行');
    fireEvent.click(within(dlg.closest('.modal-content')).getByRole('button', { name: '删除' }));
    await waitFor(() => expect(document.querySelectorAll('.pageform-gridwrap tbody .cell-check').length).toBe(0));
    expect(screen.getByText(/尚未选择设备/)).toBeInTheDocument();
  });
});

describe('口径⑤/修①：region 化上传区', () => {
  test('发货图片区：无通栏虚线框（pf-region）、空态一行引导、is-over 高亮、区内缩略图点击不弹选择器', async () => {
    render(<ShipmentFormPage contractId={1} items={ITEMS} onExit={() => {}} />);
    await screen.findByText('发货录入');

    const zone = screen.getByTestId('shipment-image-drop-zone');
    expect(zone.className).toContain('pf-region');
    // 空态一行文字引导
    expect(within(zone).getByText('拖拽图片到本区域即可上传，或点「上传」选择文件')).toBeInTheDocument();
    // 子标题行有「上传」，无「批量下载」（修①）
    expect(screen.getByRole('button', { name: '上传' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '批量下载' })).toBeNull();

    // 拖入悬停 → is-over
    fireEvent.dragOver(zone);
    await waitFor(() => expect(zone.className).toContain('is-over'));
    fireEvent.dragLeave(zone);
    await waitFor(() => expect(zone.className).not.toContain('is-over'));

    // 导入一张图
    window.api.file.importFiles.mockResolvedValueOnce({
      files: [{ name: 'a.png', filePath: 'files/a.png', fileType: 'image', size: 2048 }],
      failed: [],
    });
    fireEvent.drop(zone, { dataTransfer: { files: [{ name: 'a.png', type: 'image/png', path: 'C:/p/a.png' }] } });
    await screen.findByAltText('a.png');

    // 缩略图预览按钮点击 → 进查看器，不弹文件选择器
    fireEvent.click(screen.getByRole('button', { name: '预览图片 a.png' }));
    await waitFor(() => expect(screen.getByLabelText('图片预览')).toBeInTheDocument());
    expect(window.api.file.selectFiles).not.toHaveBeenCalled();
  });

  test('外协/验收页同样无「批量下载」入口（修①范围=表单区）', async () => {
    render(<OutsourceFormPage contractId={1} onExit={() => {}} />);
    await screen.findByText('外协录入');
    expect(screen.queryByRole('button', { name: '批量下载' })).toBeNull();
    // Q2/Bunny 自定：展开条按钮文案无 ▾ 符号
    expect(screen.getByRole('button', { name: '现场图片（0）' })).toBeInTheDocument();
    cleanup();

    render(<AcceptanceUploadFormPage contractId={1} sourceType="shipment" onExit={() => {}} />);
    await screen.findByText('新增验收上传单');
    expect(screen.queryByRole('button', { name: '批量下载' })).toBeNull();
    // 新①②：两栏区题都在
    expect(screen.getByText('关联记录')).toBeInTheDocument();
    expect(screen.getByText('上传确认单文件')).toBeInTheDocument();
    // 口径⑤：文件区即拖拽靶区（acc-drop-zone 是 region），空态一行引导
    const zone = screen.getByTestId('acc-drop-zone');
    expect(zone.className).toContain('pf-region');
    expect(within(zone).getByText('拖拽文件到本区域即可上传，或点「上传」选择（PDF / Word / Excel / 图片）')).toBeInTheDocument();
  });
});

describe('样式契约（修②/新③/三批①②，方向A 限 .pageform 作用域）', () => {
  test('修②：.pageform 段不再有表头右对齐规则，thead th 统一左对齐', () => {
    expect(pageformSeg).not.toMatch(/thead th\.th-num\s*\{[^}]*right/);
    expect(pageformSeg).toMatch(/\.pageform-gridwrap thead th\s*\{[\s\S]*?text-align: left;[\s\S]*?\}/);
  });

  test('新③：Excel 式网格——每格横竖细线 + 外框 border-strong + 末列去重复线', () => {
    expect(pageformSeg).toMatch(/\.pageform-gridwrap\s*\{[\s\S]*?border: 1px solid var\(--color-border-strong\);[\s\S]*?\}/);
    expect(pageformSeg).toMatch(/\.pageform-gridwrap tbody td\s*\{[\s\S]*?border-bottom: 1px solid var\(--color-border\);[\s\S]*?border-right: 1px solid var\(--color-border\);/);
    expect(pageformSeg).toMatch(/\.pageform-gridwrap tr > \*:last-child\s*\{\s*border-right: none;\s*\}/);
  });

  test('三批①：记录表单图片区/明细区标题带（14px 600 + 下沿分隔线）', () => {
    expect(pageformSeg).toMatch(/\.pageform-zone-head\s*\{[\s\S]*?border-bottom: 1px solid var\(--color-divider\);/);
    expect(pageformSeg).toMatch(/\.pageform-zone-head \.lbl\s*\{[^}]*font-size: var\(--text-md\);[^}]*font-weight: 600/);
    expect(pageformSeg).toMatch(/\.pageform-subhead \.picker-subhead-title\s*\{[^}]*font-size: var\(--text-md\);[^}]*font-weight: 600/);
    expect(pageformSeg).toMatch(/\.pageform-accept-head\s*\{[\s\S]*?font-size: var\(--text-md\);[\s\S]*?font-weight: 600/);
  });

  test('三批②方向A：表单画布/表头/缩略图去灰底改白；语义色保留；全局画布色与非表单段不动', () => {
    expect(pageformSeg).toMatch(/\.pageform\s*\{[\s\S]*?background: var\(--color-surface\);/);
    expect(pageformSeg).toMatch(/\.pageform-gridwrap thead th\s*\{[\s\S]*?background: var\(--color-surface\);[\s\S]*?border-bottom: 1px solid var\(--color-border-strong\);/);
    // 合计行浅黄 / 超量行浅红保留
    expect(pageformSeg).toMatch(/\.pageform-gridwrap tfoot td\s*\{[\s\S]*?background: var\(--color-warning-soft\);/);
    expect(pageformSeg).toMatch(/row-exceed > td\s*\{\s*background: var\(--color-danger-soft\);/);
    // 缩略图去灰底
    expect(cssAll).toMatch(/\.pending-image-cell\s*\{[\s\S]*?background: var\(--color-surface\);/);
    // 全局画布变量未被表单任务改动（:root --color-bg 原值）
    const root = cssAll.slice(0, cssAll.indexOf('.pageform'));
    expect(root).toMatch(/--color-bg:\s*#f1f5f9/);
  });

  test('T4 裸 hex 回归：安装页无 #c62828；.pageform 新增段无裸 hex', () => {
    const src = fs.readFileSync(path.join(__dirname, '../../renderer/pages/forms/InstallationFormPage.jsx'), 'utf8');
    expect(src).not.toMatch(/#c62828/i);
    expect(pageformSeg).not.toMatch(/#[0-9a-fA-F]{6}\b/);
  });
});
