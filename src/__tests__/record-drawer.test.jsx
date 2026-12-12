/**
 * @jest-environment jsdom
 *
 * 右侧只读抽屉：打开 / 关闭 / 只读
 */
import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import RecordDrawer from '../../renderer/components/RecordDrawer';

test('open 为 true 时渲染抽屉与底部关闭按钮', () => {
  render(
    <RecordDrawer open title="发货详情 · 2026-01-15" onClose={() => {}}>
      <p>抽屉内容</p>
    </RecordDrawer>
  );
  expect(screen.getByText('发货详情 · 2026-01-15')).toBeInTheDocument();
  expect(screen.getByText('抽屉内容')).toBeInTheDocument();
  expect(screen.getByText('关闭')).toBeInTheDocument();
});

test('点底部关闭按钮触发 onClose', () => {
  const onClose = jest.fn();
  render(<RecordDrawer open onClose={onClose}>内容</RecordDrawer>);
  fireEvent.click(screen.getByText('关闭'));
  expect(onClose).toHaveBeenCalled();
});

test('点蒙版（dialog 自身）关闭，点面板内容不关闭', () => {
  const onClose = jest.fn();
  render(
    <RecordDrawer open onClose={onClose}>
      <span>面板里的内容</span>
    </RecordDrawer>
  );
  const overlay = document.querySelector('.record-drawer-overlay');
  fireEvent.click(overlay);
  expect(onClose).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText('面板里的内容'));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('Esc 关闭', () => {
  const onClose = jest.fn();
  render(<RecordDrawer open onClose={onClose}>内容</RecordDrawer>);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(onClose).toHaveBeenCalled();
});

test('抽屉是只读的：组件本身不提供编辑 / 删除入口', () => {
  render(
    <RecordDrawer open title="发货详情" onClose={() => {}}>
      <p>抽屉内容</p>
    </RecordDrawer>
  );
  expect(screen.queryByText('编辑')).toBeNull();
  expect(screen.queryByText('删除')).toBeNull();
  const panel = document.querySelector('.record-drawer-panel');
  expect(within(panel).queryAllByRole('button').length).toBe(1); // 只有底部一个「关闭」
});

test('open 为 false 时不渲染', () => {
  render(<RecordDrawer open={false} onClose={() => {}}>内容</RecordDrawer>);
  expect(document.querySelector('.record-drawer-overlay')).toBeNull();
});
