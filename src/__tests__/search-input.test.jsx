/**
 * @jest-environment jsdom
 *
 * 共用搜索框：放大镜 + 清空按钮
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import SearchInput from '../../renderer/components/SearchInput';

test('框内有放大镜图标与输入框', () => {
  render(<SearchInput value="" onChange={() => {}} placeholder="按设备名称筛选" />);
  const input = screen.getByPlaceholderText('按设备名称筛选');
  expect(input).toBeInTheDocument();
  expect(input.getAttribute('aria-label')).toBe('按设备名称筛选');
  expect(document.querySelector('.search-input-icon')).toBeTruthy();
});

test('没有内容时不显示清空按钮', () => {
  render(<SearchInput value="" onChange={() => {}} />);
  expect(screen.queryByLabelText('清空搜索')).toBeNull();
});

test('有内容时显示清空按钮，点它回调空串', () => {
  const onChange = jest.fn();
  render(<SearchInput value="枪机" onChange={onChange} />);
  fireEvent.click(screen.getByLabelText('清空搜索'));
  expect(onChange).toHaveBeenCalledWith('');
});

test('输入时回调新值', () => {
  const onChange = jest.fn();
  render(<SearchInput value="" onChange={onChange} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '支架' } });
  expect(onChange).toHaveBeenCalledWith('支架');
});
