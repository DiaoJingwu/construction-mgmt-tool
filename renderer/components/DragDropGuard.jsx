import React, { useEffect } from 'react';

/**
 * DragDropGuard —— document 级拖放兜底（第一道防线）。
 *
 * 拖到窗口空白处时，Chromium 默认行为是**导航到被拖拽的文件**（窗口变成文件查看器，
 * 表现为界面卡住 / 白屏，点不动）。这里在 document 上统一 preventDefault 挡掉它。
 *
 * 拖拽区自己的处理不受影响：它们在事件冒泡到 document 之前就处理完了
 * （hook 里调用了 stopPropagation）。
 *
 * 第二道防线是主进程 main.js 的 will-navigate 拦截 —— 两道都留着。
 */
export default function DragDropGuard() {
  useEffect(() => {
    const prevent = (e) => {
      e.preventDefault();
    };
    document.addEventListener('dragover', prevent);
    document.addEventListener('drop', prevent);
    return () => {
      document.removeEventListener('dragover', prevent);
      document.removeEventListener('drop', prevent);
    };
  }, []);
  return null;
}
