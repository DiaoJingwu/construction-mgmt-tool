/**
 * RecordDrawer —— 右侧只读抽屉
 *
 * 为什么用原生 <dialog>：astryx 的弹窗渲染成原生 dialog 走 top layer，
 * 普通文档流里的 fixed 浮层会被它盖住。抽屉里要开大图预览（ImageViewer
 * 也是原生 dialog），用原生 dialog 承载可以保证层级永远正确。
 *
 * 交互（设计稿 §3「详情载体」）：
 *   · 宽 560px、右侧滑出、半透明蒙版覆盖列表；
 *   · Esc 关闭、点蒙版关闭、底部一个「关闭」按钮；
 *   · 内容单栏纵向滚动；抽屉内不放编辑 / 删除。
 */

import React, { useEffect, useRef } from 'react';
import Button from './ui/Button';

export default function RecordDrawer({ open = false, title = '', onClose, children, footer }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open) {
      if (!el.open && typeof el.showModal === 'function') el.showModal();
    } else if (el.open && typeof el.close === 'function') {
      el.close();
    }
  }, [open]);

  // Esc：原生 dialog 会自己处理，这里再兜一层，保证 jsdom 与真机行为一致
  useEffect(() => {
    if (!open) return undefined;
    const handleKey = (event) => {
      if (event.key === 'Escape') onClose && onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      className="record-drawer-overlay"
      aria-label={title || '详情'}
      onClick={(event) => {
        // 点到 dialog 自身 = 点在蒙版上；点面板内部由面板 stopPropagation 拦掉
        if (event.target === event.currentTarget) onClose && onClose();
      }}
      onCancel={(event) => {
        event.preventDefault();
        onClose && onClose();
      }}
    >
      <aside className="record-drawer-panel" onClick={(event) => event.stopPropagation()}>
        <header className="record-drawer-header">
          <h3 className="record-drawer-title">{title}</h3>
        </header>
        <div className="record-drawer-body">{children}</div>
        <footer className="record-drawer-footer">
          {footer === undefined ? <Button onClick={() => onClose && onClose()}>关闭</Button> : footer}
        </footer>
      </aside>
    </dialog>
  );
}
