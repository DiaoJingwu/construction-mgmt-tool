/**
 * @jest-environment jsdom
 *
 * 项目文件卡片「…」更多菜单 —— 定位与交互
 *
 * 覆盖：
 *  · 菜单 portal 到 body（卡片 overflow:hidden 裁不掉），fixed 定位；
 *  · 默认**向下**展开，**右边缘与「…」按钮右边缘对齐**（实机反馈「不要往左上，要往右下」）；
 *  · 下方空间不足时**向上翻转**，但水平方向仍保持右对齐；
 *  · 点菜单外部空白处关闭；Esc 关闭；
 *  · 同一时刻只允许一个菜单打开（打开另一张卡片时前一个自动收起）；
 *  · 菜单项仍是「收藏 / 导出 / 删除」三项纯文字，功能逻辑未变。
 */

import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import ProjectFilesTab from '../../renderer/components/ProjectFilesTab';
import { computeFloatingPosition } from '../../renderer/hooks/useFloatingPosition';

const ROWS = [
  {
    id: 1,
    contract_id: 1,
    file_name: '施工合同.pdf',
    file_path: 'files/a.pdf',
    file_type: 'pdf',
    file_size: 2048,
    is_favorite: 0,
    remark: '',
    created_at: '2026-03-02 10:00:00',
  },
  {
    id: 2,
    contract_id: 1,
    file_name: '工程量清单.xlsx',
    file_path: 'files/b.xlsx',
    file_type: 'excel',
    file_size: 1024 * 1024 * 3,
    is_favorite: 1,
    remark: '',
    created_at: '2026-03-01 09:00:00',
  },
];

function mockRows(rows) {
  window.api.db.query.mockImplementation((sql) => {
    if (String(sql).includes('FROM project_files')) return rows;
    return [];
  });
}

beforeEach(() => {
  window.localStorage.clear();
  mockRows(ROWS);
  window.api.projectFile.remove = jest.fn().mockResolvedValue({ changes: 1 });
  window.api.projectFile.setFavorite = jest.fn().mockResolvedValue({ changes: 1 });
  window.api.projectFile.export = jest.fn().mockResolvedValue({ path: 'C:\\out\\x.pdf' });
  window.api.shell.openPath = jest.fn().mockResolvedValue('');
});

async function renderCards() {
  render(<ProjectFilesTab contractId={1} onDataChange={() => {}} />);
  await screen.findByTestId('project-files-table');
  fireEvent.click(screen.getByRole('button', { name: '卡片视图' }));
  return screen.findByTestId('project-files-cards');
}

/**
 * 给「…」按钮与菜单面板打桩几何尺寸，让 jsdom 里也能算出定位结果。
 * @param {number} btnRight 「…」按钮右边缘 x
 * @param {number} btnBottom 「…」按钮下边缘 y
 * @param {number} menuWidth 菜单宽度
 * @param {number} menuHeight 菜单高度
 */
function stubGeometry({ btnRight, btnBottom, menuWidth, menuHeight }) {
  const original = Element.prototype.getBoundingClientRect;
  return jest.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function () {
    const cls = this.className && String(this.className);
    if (typeof cls === 'string' && cls.includes('file-card-more-btn')) {
      return {
        x: btnRight - 24,
        y: btnBottom - 24,
        left: btnRight - 24,
        top: btnBottom - 24,
        right: btnRight,
        bottom: btnBottom,
        width: 24,
        height: 24,
      };
    }
    if (typeof cls === 'string' && cls.includes('file-card-menu')) {
      return {
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: menuWidth,
        bottom: menuHeight,
        width: menuWidth,
        height: menuHeight,
      };
    }
    return original.call(this);
  });
}

describe('浮层定位算法 computeFloatingPosition', () => {
  const anchorRect = { left: 700, top: 300, right: 724, bottom: 324 };
  const size = { width: 132, height: 100 };
  const viewport = { width: 1200, height: 800 };

  test('默认向下展开，右边缘与锚点右边缘对齐', () => {
    const pos = computeFloatingPosition(anchorRect, size, viewport, 'end');
    expect(pos.placement).toBe('down');
    expect(pos.top).toBe(anchorRect.bottom + 8);
    expect(pos.left).toBe(anchorRect.right - size.width);
  });

  test('下方空间不足 → 向上翻转，但水平方向仍右对齐', () => {
    const lowViewport = { width: 1200, height: 360 };
    const pos = computeFloatingPosition(anchorRect, size, lowViewport, 'end');
    expect(pos.placement).toBe('up');
    expect(pos.top).toBe(anchorRect.top - 8 - size.height);
    // 水平方向不改成左对齐：右边缘仍与锚点右边缘对齐
    expect(pos.left).toBe(anchorRect.right - size.width);
  });

  test('左右都不够时夹在视口内，不被裁切', () => {
    const tiny = { width: 200, height: 120 };
    const pos = computeFloatingPosition(anchorRect, size, tiny, 'end');
    expect(pos.left).toBeGreaterThanOrEqual(0);
    expect(pos.left + size.width).toBeLessThanOrEqual(tiny.width);
    expect(pos.top).toBeGreaterThanOrEqual(0);
  });
});

describe('项目文件卡片「…」菜单 · 定位', () => {
  test('菜单 portal 到 body（不被卡片 overflow 裁掉），fixed 定位', async () => {
    await renderCards();

    const card = screen.getByTestId('file-card-1');
    fireEvent.click(within(card).getByRole('button', { name: '更多操作 施工合同.pdf' }));

    const menu = await screen.findByTestId('file-card-menu');
    // portal：菜单不在卡片的 DOM 子树里
    expect(card.contains(menu)).toBe(false);
    expect(document.body.contains(menu)).toBe(true);
    expect(menu.className).toContain('file-card-menu');
  });

  test('默认向下展开，右边缘与「…」按钮右边缘对齐', async () => {
    await renderCards();

    const card = screen.getByTestId('file-card-1');
    const moreBtn = within(card).getByRole('button', { name: '更多操作 施工合同.pdf' });
    const spy = stubGeometry({ btnRight: 900, btnBottom: 500, menuWidth: 132, menuHeight: 100 });

    fireEvent.click(moreBtn);
    const menu = await screen.findByTestId('file-card-menu');

    await waitFor(() => {
      expect(menu.getAttribute('data-placement')).toBe('down');
    });
    expect(menu.style.top).toBe('508px'); // 按钮下沿 500 + 间距 8
    expect(menu.style.left).toBe('768px'); // 按钮右沿 900 - 菜单宽 132
    spy.mockRestore();
  });

  test('下方空间不足 → 向上翻转，水平方向仍右对齐', async () => {
    await renderCards();

    const card = screen.getByTestId('file-card-1');
    const moreBtn = within(card).getByRole('button', { name: '更多操作 施工合同.pdf' });
    const spy = stubGeometry({ btnRight: 900, btnBottom: 500, menuWidth: 132, menuHeight: 100 });
    // 视口压到按钮下方 → 下方放不下菜单
    const innerHeight = window.innerHeight;
    Object.defineProperty(window, 'innerHeight', { value: 540, configurable: true });

    fireEvent.click(moreBtn);
    const menu = await screen.findByTestId('file-card-menu');

    await waitFor(() => {
      expect(menu.getAttribute('data-placement')).toBe('up');
    });
    expect(menu.style.top).toBe('368px'); // 按钮上沿 476 - 间距 8 - 菜单高 100
    expect(menu.style.left).toBe('768px'); // 翻转后仍右对齐
    spy.mockRestore();
    Object.defineProperty(window, 'innerHeight', { value: innerHeight, configurable: true });
  });
});

describe('项目文件卡片「…」菜单 · 交互', () => {
  test('菜单项仍是「收藏 / 导出 / 删除」三项纯文字', async () => {
    await renderCards();

    const card = screen.getByTestId('file-card-1');
    fireEvent.click(within(card).getByRole('button', { name: '更多操作 施工合同.pdf' }));

    const menu = await screen.findByRole('menu');
    const items = within(menu).getAllByRole('menuitem').map((b) => b.textContent.trim());
    expect(items).toEqual(['收藏', '导出', '删除']);
  });

  test('点菜单外部空白处关闭', async () => {
    await renderCards();

    const card = screen.getByTestId('file-card-1');
    fireEvent.click(within(card).getByRole('button', { name: '更多操作 施工合同.pdf' }));
    await screen.findByRole('menu');

    fireEvent.mouseDown(document.body);

    await waitFor(() => {
      expect(screen.queryByRole('menu')).toBeNull();
    });
  });

  test('Esc 关闭菜单', async () => {
    await renderCards();

    const card = screen.getByTestId('file-card-1');
    fireEvent.click(within(card).getByRole('button', { name: '更多操作 施工合同.pdf' }));
    await screen.findByRole('menu');

    fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('menu')).toBeNull();
    });
  });

  test('同一时刻只开一个菜单：打开另一张卡片的菜单，前一个自动收起', async () => {
    await renderCards();

    fireEvent.click(
      within(screen.getByTestId('file-card-1')).getByRole('button', { name: '更多操作 施工合同.pdf' })
    );
    await screen.findByRole('menu');

    fireEvent.click(
      within(screen.getByTestId('file-card-2')).getByRole('button', { name: '更多操作 工程量清单.xlsx' })
    );

    await waitFor(() => {
      expect(screen.getAllByRole('menu')).toHaveLength(1);
    });
    // 展开的是第二张卡片的菜单
    const items = within(screen.getByRole('menu')).getAllByRole('menuitem').map((b) => b.textContent.trim());
    expect(items).toEqual(['取消收藏', '导出', '删除']);
  });

  test('菜单里的「导出」→ 走 projectFile.export，不触发打开', async () => {
    await renderCards();

    const card = screen.getByTestId('file-card-1');
    fireEvent.click(within(card).getByRole('button', { name: '更多操作 施工合同.pdf' }));
    const menu = await screen.findByRole('menu');
    fireEvent.click(within(menu).getByRole('menuitem', { name: '导出' }));

    await waitFor(() => {
      expect(window.api.projectFile.export).toHaveBeenCalledWith({ id: 1, name: '施工合同.pdf' });
    });
    expect(window.api.shell.openPath).not.toHaveBeenCalled();
  });
});