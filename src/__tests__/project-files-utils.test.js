/**
 * @jest-environment jsdom
 *
 * 项目文件管理 · 纯函数测试
 *
 * 覆盖：
 *  · formatFileSize —— 字节数 → B / KB / MB / GB（1 位小数）；缺失 → 「—」
 *  · viewPreference —— 展示方式（列表 · 卡片）的 localStorage 持久化
 */

import { formatFileSize } from '../../renderer/utils/formatFileSize';
import {
  VIEW_MODE_LIST,
  VIEW_MODE_CARD,
  DEFAULT_VIEW_MODE,
  isViewMode,
  readViewMode,
  writeViewMode,
  VIEW_MODE_STORAGE_KEY,
} from '../../renderer/utils/viewPreference';

describe('formatFileSize · 文件大小格式化', () => {
  test('字节级：不足 1 KB 显示整数 B', () => {
    expect(formatFileSize(0)).toBe('0 B');
    expect(formatFileSize(1)).toBe('1 B');
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(1023)).toBe('1023 B');
  });

  test('KB / MB / GB：保留 1 位小数', () => {
    expect(formatFileSize(1024)).toBe('1.0 KB');
    expect(formatFileSize(2048)).toBe('2.0 KB');
    expect(formatFileSize(1536)).toBe('1.5 KB');
    expect(formatFileSize(1024 * 1024)).toBe('1.0 MB');
    expect(formatFileSize(1024 * 1024 * 3)).toBe('3.0 MB');
    expect(formatFileSize(1024 * 1024 * 1024)).toBe('1.0 GB');
    expect(formatFileSize(1024 * 1024 * 1024 * 2.5)).toBe('2.5 GB');
  });

  test('超过 1 TB 仍以 GB 计（不引出更多单位）', () => {
    expect(formatFileSize(1024 * 1024 * 1024 * 2048)).toBe('2048.0 GB');
  });

  test('存量记录没有大小 → 显示「—」，不写 0', () => {
    expect(formatFileSize(null)).toBe('—');
    expect(formatFileSize(undefined)).toBe('—');
    expect(formatFileSize('')).toBe('—');
  });

  test('非法值 → 显示「—」', () => {
    expect(formatFileSize(-1)).toBe('—');
    expect(formatFileSize('abc')).toBe('—');
    expect(formatFileSize(NaN)).toBe('—');
  });
});

describe('viewPreference · 展示方式持久化', () => {
  test('默认值是列表视图', () => {
    expect(DEFAULT_VIEW_MODE).toBe(VIEW_MODE_LIST);
    expect(VIEW_MODE_LIST).toBe('list');
    expect(VIEW_MODE_CARD).toBe('card');
  });

  test('只认得两种展示方式', () => {
    expect(isViewMode('list')).toBe(true);
    expect(isViewMode('card')).toBe(true);
    expect(isViewMode('grid')).toBe(false);
    expect(isViewMode(null)).toBe(false);
  });

  test('写入后能读回', () => {
    writeViewMode(VIEW_MODE_CARD);
    expect(window.localStorage.getItem(VIEW_MODE_STORAGE_KEY)).toBe('card');
    expect(readViewMode()).toBe(VIEW_MODE_CARD);
  });

  test('没写过 → 读回默认列表视图', () => {
    window.localStorage.clear();
    expect(readViewMode()).toBe(VIEW_MODE_LIST);
  });

  test('存了非法值 → 静默回落默认', () => {
    window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, 'garbage');
    expect(readViewMode()).toBe(VIEW_MODE_LIST);
  });

  test('写非法值被忽略（不污染本地存储）', () => {
    window.localStorage.clear();
    writeViewMode('garbage');
    expect(window.localStorage.getItem(VIEW_MODE_STORAGE_KEY)).toBeNull();
  });

  test('存储不可用（抛异常）→ 读回落默认、写静默忽略', () => {
    const broken = {
      getItem() { throw new Error('denied'); },
      setItem() { throw new Error('denied'); },
    };
    expect(readViewMode(broken)).toBe(VIEW_MODE_LIST);
    expect(() => writeViewMode(VIEW_MODE_CARD, broken)).not.toThrow();
  });
});
