/**
 * @jest-environment jsdom
 *
 * ConfirmDialog —— 应用内统一确认弹窗
 *
 * 覆盖：
 *   · 结构与参照样板（项目文件管理「删除项目文件」弹窗）一致：标题 / 正文 / 危险提示 / 底部取消+确认删除
 *   · 语义：点「确认删除」才触发 onConfirm；取消 / ✕ / 遮罩 / Esc 一律只触发 onClose
 *   · 非危险场景（danger=false）用「继续」按钮，且不是危险色
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import ConfirmDialog from '../../renderer/components/ui/ConfirmDialog';

afterEach(() => {
  cleanup();
});

/** 确认弹窗容器（astryx Dialog 渲染成原生 dialog，挂在 body 下）。 */
function dialogBox() {
  return document.querySelector('.modal-content');
}

describe('ConfirmDialog · 结构与视觉（参照「删除项目文件」弹窗）', () => {
  test('标题 / 正文 / 危险提示 / 底部「取消」+「确认删除」都在', () => {
    render(
      <ConfirmDialog
        open
        title="删除项目文件"
        message={<>确定删除 <strong>合同.pdf</strong> 吗？</>}
        detail="文件会一并从本地数据目录删除，此操作不可恢复。"
        onConfirm={() => {}}
        onClose={() => {}}
      />
    );

    const box = dialogBox();
    expect(box).toBeTruthy();
    // 标题
    expect(box.querySelector('.modal-header span').textContent.trim()).toBe('删除项目文件');
    // 正文：涉及对象名加粗
    expect(box.querySelector('.modal-body strong').textContent).toBe('合同.pdf');
    // 一行危险提示
    const danger = box.querySelector('.modal-body .danger-text');
    expect(danger).toBeTruthy();
    expect(danger.textContent).toContain('此操作不可恢复');
    // 底部操作条：取消 + 确认删除
    const footer = box.querySelector('.modal-footer');
    expect(footer).toBeTruthy();
    const labels = Array.from(footer.querySelectorAll('button')).map((b) => b.textContent.trim());
    expect(labels).toEqual(['取消', '确认删除']);
    // 确认按钮是危险色
    const confirmBtn = Array.from(footer.querySelectorAll('button')).find((b) => b.textContent.trim() === '确认删除');
    expect(confirmBtn.className).toContain('btn-danger');
  });

  test('open=false 时不渲染任何东西', () => {
    render(
      <ConfirmDialog open={false} title="删除发货记录" message="确定删除吗？" onConfirm={() => {}} onClose={() => {}} />
    );
    expect(dialogBox()).toBeNull();
  });

  test('danger=false 时确认按钮不是危险色（用于「更改标记」这类非删除场景）', () => {
    render(
      <ConfirmDialog
        open
        title="更改标记"
        message="该设备已有发货/安装记录，确定继续？"
        detail="继续后该设备会按新标记重新归类，报表分类随之变化。"
        confirmText="继续"
        danger={false}
        onConfirm={() => {}}
        onClose={() => {}}
      />
    );
    const box = dialogBox();
    const btn = Array.from(box.querySelectorAll('button')).find((b) => b.textContent.trim() === '继续');
    expect(btn).toBeTruthy();
    expect(btn.className).not.toContain('btn-danger');
    expect(box.querySelector('.danger-text')).toBeNull();
    expect(box.querySelector('.warning-text')).toBeTruthy();
  });
});

describe('ConfirmDialog · 确认语义', () => {
  test('点「确认删除」→ 触发 onConfirm', async () => {
    const onConfirm = jest.fn();
    const onClose = jest.fn();
    render(
      <ConfirmDialog open title="删除发货记录" message="确定删除吗？" onConfirm={onConfirm} onClose={onClose} />
    );

    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  test('点「取消」→ 只触发 onClose，不触发 onConfirm', async () => {
    const onConfirm = jest.fn();
    const onClose = jest.fn();
    render(
      <ConfirmDialog open title="删除发货记录" message="确定删除吗？" onConfirm={onConfirm} onClose={onClose} />
    );

    fireEvent.click(screen.getByRole('button', { name: '取消' }));

    expect(onClose).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  test('点头部 ✕ → 只触发 onClose，不触发 onConfirm', async () => {
    const onConfirm = jest.fn();
    const onClose = jest.fn();
    render(
      <ConfirmDialog open title="删除发货记录" message="确定删除吗？" onConfirm={onConfirm} onClose={onClose} />
    );

    fireEvent.click(document.querySelector('.modal-close'));

    expect(onClose).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  test('点遮罩 → 只触发 onClose，不触发 onConfirm', async () => {
    const onConfirm = jest.fn();
    const onClose = jest.fn();
    render(
      <ConfirmDialog open title="删除发货记录" message="确定删除吗？" onConfirm={onConfirm} onClose={onClose} />
    );

    // 遮罩点击 = 按在 <dialog> 根元素上（astryx 的 backdrop press 规则）
    const overlay = document.querySelector('dialog');
    expect(overlay).toBeTruthy();
    fireEvent.pointerDown(overlay);
    fireEvent.pointerUp(overlay);
    fireEvent.click(overlay);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onConfirm).not.toHaveBeenCalled();
  });

  test('按 Esc → 只触发 onClose，不触发 onConfirm', async () => {
    const onConfirm = jest.fn();
    const onClose = jest.fn();
    render(
      <ConfirmDialog open title="删除发货记录" message="确定删除吗？" onConfirm={onConfirm} onClose={onClose} />
    );

    fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
