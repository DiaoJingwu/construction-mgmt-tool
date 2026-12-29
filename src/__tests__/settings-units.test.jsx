/**
 * @jest-environment jsdom
 *
 * 基础设置 · 外协单位库页（v17）
 *
 * 口径：5 列（无「引用记录数」列）；无顶部提示条 / 行内来源标签；
 * 停用/启用每行恒在且与删除解耦；被引用禁删；删除走应用内确认弹窗；
 * 工具栏唯一主按钮，空态不重复放按钮；新增弹窗必填校验进顶部提示框。
 */

import React from 'react';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import SettingsUnitsPage from '../../renderer/pages/SettingsUnitsPage';

const UNITS = [
  { id: 1, name: '华润安装', contact: '老李', phone: '13900000001', is_active: 1, referenced: true },
  { id: 2, name: '中劲建工', contact: '', phone: '', is_active: 1, referenced: false },
  { id: 3, name: '已停用的队', contact: '', phone: '', is_active: 0, referenced: false },
];

beforeEach(() => {
  window.api.outsourceUnit.list.mockReset();
  window.api.outsourceUnit.list.mockResolvedValue(UNITS.map((u) => ({ ...u })));
  window.api.outsourceUnit.create.mockReset();
  window.api.outsourceUnit.create.mockResolvedValue({ id: 9 });
  window.api.outsourceUnit.update.mockReset();
  window.api.outsourceUnit.update.mockResolvedValue({ changes: 1 });
  window.api.outsourceUnit.remove.mockReset();
  window.api.outsourceUnit.remove.mockResolvedValue({ changes: 1 });
  window.api.outsourceUnit.setStatus.mockReset();
  window.api.outsourceUnit.setStatus.mockResolvedValue({ changes: 1 });
});

/** 取某单位所在行。 */
function rowOf(name) {
  const cells = screen.getAllByText(name);
  return cells[0].closest('tr');
}

describe('单位库页 · 列表形制', () => {
  test('5 列：名称/联系人/电话/状态/操作；不显示引用记录数列；无导入提示条/来源标签', async () => {
    render(<SettingsUnitsPage />);
    const table = await screen.findByTestId('outsource-units-table');
    const headers = Array.from(table.querySelectorAll('thead th')).map((th) => th.textContent.trim());
    expect(headers).toEqual(['名称', '联系人', '电话', '状态', '操作']);
    expect(screen.queryByText(/引用记录数/)).toBeNull();
    expect(screen.queryByText(/由历史单位名/)).toBeNull();
    expect(screen.queryByText(/历史导入/)).toBeNull();
  });

  test('停用/启用每行恒在；删除仅未被引用行出现', async () => {
    render(<SettingsUnitsPage />);
    await screen.findByTestId('outsource-units-table');

    const usedRow = rowOf('华润安装'); // referenced
    expect(within(usedRow).getByText('停用')).toBeInTheDocument();
    expect(within(usedRow).queryByText('删除')).toBeNull();

    const freshRow = rowOf('中劲建工');
    expect(within(freshRow).getByText('停用')).toBeInTheDocument();
    expect(within(freshRow).getByText('删除')).toBeInTheDocument();

    const offRow = rowOf('已停用的队');
    expect(within(offRow).getByText('启用')).toBeInTheDocument();
    expect(within(offRow).getByText('删除')).toBeInTheDocument();
    expect(within(offRow).getByText('停用')).toBeInTheDocument() === false;
  });

  test('空态不重复放「新增单位」按钮（工具栏唯一主按钮）', async () => {
    window.api.outsourceUnit.list.mockResolvedValue([]);
    render(<SettingsUnitsPage />);
    await screen.findByText('暂无外协单位');
    expect(screen.getAllByRole('button', { name: '新增单位' })).toHaveLength(1);
  });
});

describe('单位库页 · 停用 / 启用', () => {
  test('点「停用」→ setStatus(0) 并提示「新记录不可选，历史单据不受影响」', async () => {
    render(<SettingsUnitsPage />);
    await screen.findByTestId('outsource-units-table');
    fireEvent.click(within(rowOf('华润安装')).getByText('停用'));
    await waitFor(() => {
      expect(window.api.outsourceUnit.setStatus).toHaveBeenCalledWith({ id: 1, isActive: 0 });
    });
    expect(await screen.findByText('已停用：新记录不可选，历史单据不受影响')).toBeInTheDocument();
  });

  test('点「启用」→ setStatus(1)', async () => {
    render(<SettingsUnitsPage />);
    await screen.findByTestId('outsource-units-table');
    fireEvent.click(within(rowOf('已停用的队')).getByText('启用'));
    await waitFor(() => {
      expect(window.api.outsourceUnit.setStatus).toHaveBeenCalledWith({ id: 3, isActive: 1 });
    });
  });
});

describe('单位库页 · 删除走应用内确认', () => {
  test('点「删除」弹确认框，确认后才调 remove', async () => {
    render(<SettingsUnitsPage />);
    await screen.findByTestId('outsource-units-table');
    fireEvent.click(within(rowOf('中劲建工')).getByText('删除'));
    await global.waitForConfirmDialog();
    expect(screen.getByText('删除外协单位')).toBeInTheDocument();
    await global.clickConfirmDialog();
    await waitFor(() => expect(window.api.outsourceUnit.remove).toHaveBeenCalledWith({ id: 2 }));
  });

  test('确认框点「取消」→ 不删', async () => {
    render(<SettingsUnitsPage />);
    await screen.findByTestId('outsource-units-table');
    fireEvent.click(within(rowOf('中劲建工')).getByText('删除'));
    await global.clickConfirmDialog('取消');
    expect(window.api.outsourceUnit.remove).not.toHaveBeenCalled();
  });
});

describe('单位库页 · 新增单位弹窗', () => {
  test('名称必填：空名保存 → 顶部悬浮 Toast，不调接口', async () => {
    render(<SettingsUnitsPage />);
    await screen.findByTestId('outsource-units-table');
    fireEvent.click(screen.getByRole('button', { name: '新增单位' }));
    // 工具栏按钮与弹窗标题同名，容器按 contentClassName 定位
    const box = await waitFor(() => document.querySelector('.modal-content.unit-form-modal'));
    fireEvent.click(within(box).getByRole('button', { name: '保存' }));
    // 操作反馈改为全局悬浮 Toast：在弹窗内容盒之外，旧顶部框 .modal-alert-slot 已删
    const err = await screen.findByRole('alert');
    expect(err).toHaveClass('toast', 'toast-danger');
    expect(err.textContent).toContain('请输入单位名称');
    expect(err.closest('.modal-content')).toBeNull();
    expect(document.querySelector('.modal-alert-slot')).toBeNull();
    expect(window.api.outsourceUnit.create).not.toHaveBeenCalled();
  });

  test('填名称保存 → create 收到去空格后的字段', async () => {
    render(<SettingsUnitsPage />);
    await screen.findByTestId('outsource-units-table');
    fireEvent.click(screen.getByRole('button', { name: '新增单位' }));
    // 工具栏按钮与弹窗标题同名，容器按 contentClassName 定位
    const box = await waitFor(() => document.querySelector('.modal-content.unit-form-modal'));
    fireEvent.change(within(box).getByLabelText(/名称/), { target: { value: ' 新队 ' } });
    fireEvent.change(within(box).getByLabelText('联系人'), { target: { value: '小张' } });
    fireEvent.click(within(box).getByRole('button', { name: '保存' }));
    await waitFor(() => {
      expect(window.api.outsourceUnit.create).toHaveBeenCalledWith({ name: '新队', contact: '小张', phone: '' });
    });
  });
});
