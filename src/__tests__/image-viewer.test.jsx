/**
 * @jest-environment jsdom
 *
 * ImageViewer —— 全站统一大图查看器（2026-12-29 交互定稿；2026-12-30 工具条图标化 + 单张下载）
 *  · 滚轮缩放 + 缩小/放大图标按钮，缩放比例常显，0.2x ~ 8x 钳制
 *  · 拖动平移（超过阈值算拖动）；双击复位；旋转拆「向左转 / 向右转」90° 步进；
 *  · 关闭手势：只有「未发生拖动且点在图片外背景」才关闭，拖动后松手的点击不关闭
 *  · 上一张 / 下一张翻看同一批图；换图后变换复位
 */

import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ImageViewer from '../../renderer/components/ImageViewer';

let seq = 0;
function imgPath() {
  seq += 1;
  return `files/viewer-test-${seq}.png`;
}

function renderViewer(overrides = {}) {
  const onClose = jest.fn();
  const props = {
    images: [{ path: imgPath(), name: '图一.png' }],
    startIndex: 0,
    visible: true,
    onClose,
    ...overrides,
  };
  render(<ImageViewer {...props} />);
  return { onClose, props };
}

function getViewer() {
  return document.querySelector('.image-viewer-overlay');
}

async function getCanvas() {
  await waitFor(() => {
    expect(document.querySelector('.image-viewer-canvas')).toBeTruthy();
  });
  return document.querySelector('.image-viewer-canvas');
}

beforeEach(() => {
  window.api.file.readFile.mockResolvedValue({ data: 'AAAA', ext: '.png' });
});

describe('ImageViewer · 缩放 / 旋转 / 复位', () => {
  test('工具条显示当前缩放比例，放大 / 缩小按钮联动比例与 transform', async () => {
    renderViewer();
    const viewer = getViewer();
    await getCanvas();

    expect(viewer.querySelector('.image-viewer-zoom').textContent).toBe('100%');

    fireEvent.click(screen.getByRole('button', { name: '放大' }));
    await waitFor(() => {
      expect(screen.getByText('125%')).toBeInTheDocument();
    });
    const canvas = document.querySelector('.image-viewer-canvas');
    expect(canvas.style.transform).toContain('scale(1.25)');

    fireEvent.click(screen.getByRole('button', { name: '缩小' }));
    await waitFor(() => {
      expect(screen.getByText('100%')).toBeInTheDocument();
    });
  });

  test('滚轮向上放大、向下缩小（非被动监听，preventDefault 生效）', async () => {
    renderViewer();
    const viewer = getViewer();
    await getCanvas();

    fireEvent.wheel(viewer, { deltaY: -120 });
    await waitFor(() => {
      expect(screen.getByText('125%')).toBeInTheDocument();
    });
    fireEvent.wheel(viewer, { deltaY: 120 });
    await waitFor(() => {
      expect(screen.getByText('100%')).toBeInTheDocument();
    });
  });

  test('缩放钳制在 0.2x ~ 8x，到达边界按钮禁用', async () => {
    renderViewer();
    await getCanvas();
    const zoomOut = screen.getByRole('button', { name: '缩小' });
    for (let i = 0; i < 14; i++) fireEvent.click(zoomOut);
    await waitFor(() => {
      expect(screen.getByText('20%')).toBeInTheDocument();
    });
    expect(zoomOut.disabled).toBe(true);
  });

  test('向右转 +90°、向左转 +270° 步进；双击图片复位全部变换', async () => {
    renderViewer();
    const canvas = await getCanvas();

    fireEvent.click(screen.getByRole('button', { name: '放大' }));
    fireEvent.click(screen.getByRole('button', { name: '向右转' }));
    await waitFor(() => {
      expect(canvas.style.transform).toContain('rotate(90deg)');
    });
    expect(canvas.style.transform).toContain('scale(1.25)');

    fireEvent.doubleClick(canvas);
    await waitFor(() => {
      expect(canvas.style.transform).toContain('scale(1)');
    });
    expect(canvas.style.transform).toContain('rotate(0deg)');
    expect(screen.getByText('100%')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '向左转' }));
    await waitFor(() => {
      expect(canvas.style.transform).toContain('rotate(270deg)');
    });
  });
});

describe('ImageViewer · 工具条图标化与单张下载（2026-12-30）', () => {
  test('缩放/旋转/复位/下载全图标化：按钮无文字、含内联 svg，aria-label 与 title 中文一致', async () => {
    renderViewer();
    await getCanvas();

    ['缩小', '放大', '向左转', '向右转', '复位', '下载'].forEach((label) => {
      const btn = screen.getByRole('button', { name: label });
      expect(btn).toHaveAttribute('title', label);
      expect(btn.querySelector('svg')).toBeTruthy();
      expect(btn.textContent).toBe('');
    });
  });

  test('工具条顺序：缩小｜比例｜放大｜左转｜右转｜复位｜下载', async () => {
    renderViewer();
    await getCanvas();
    const toolbar = document.querySelector('.image-viewer-toolbar');
    const order = Array.from(toolbar.querySelectorAll('button, .image-viewer-zoom')).map(
      (el) => el.getAttribute('aria-label') || el.textContent
    );
    expect(order).toEqual(['缩小', '100%', '放大', '向左转', '向右转', '复位', '下载']);
  });

  test('单张下载 → file:downloadAttachment（默认文件名 = 原图名），原件不动', async () => {
    const path = 'files/viewer-dl.png';
    window.api.file.downloadAttachment.mockResolvedValue('D:\\save\\现场照片.png');
    renderViewer({ images: [{ path, name: '现场照片.png' }] });
    await getCanvas();

    fireEvent.click(screen.getByRole('button', { name: '下载' }));
    await waitFor(() => {
      expect(window.api.file.downloadAttachment).toHaveBeenCalledWith({
        filePath: path,
        defaultName: '现场照片.png',
      });
    });
  });

  test('下载抛错 → 悬浮提醒，不弹窗不卡死', async () => {
    window.api.file.downloadAttachment.mockRejectedValueOnce(new Error('附件不存在'));
    renderViewer();
    await getCanvas();

    fireEvent.click(screen.getByRole('button', { name: '下载' }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('下载失败');
    });
  });
});

describe('ImageViewer · 拖动与关闭手势', () => {
  function drag(canvas, from, to) {
    fireEvent.mouseDown(canvas, { button: 0, clientX: from[0], clientY: from[1] });
    fireEvent.mouseMove(document, { button: 0, clientX: to[0], clientY: to[1] });
    fireEvent.mouseUp(document, { button: 0 });
  }

  test('拖动图片后落点点在背景上 → 不关闭；之后的背景点击才关闭', async () => {
    const { onClose } = renderViewer();
    const viewer = getViewer();
    const canvas = await getCanvas();

    drag(canvas, [50, 50], [220, 180]);
    // 画布 transform 已平移
    expect(canvas.style.transform).toContain('translate(170px, 130px)');

    // 拖动结束后的那一次「背景点击」（浏览器会补发 click）不得关闭
    fireEvent.click(viewer);
    expect(onClose).not.toHaveBeenCalled();

    // 没有拖动时点在背景 → 关闭
    fireEvent.click(viewer);
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  test('点在图片本身 / 工具条上不关闭', async () => {
    const { onClose } = renderViewer();
    const canvas = await getCanvas();
    fireEvent.click(canvas);
    fireEvent.click(screen.getByRole('button', { name: '放大' }));
    expect(onClose).not.toHaveBeenCalled();
  });

  test('微小位移（低于阈值）不算拖动，抬手点击背景仍关闭', async () => {
    const { onClose } = renderViewer();
    const viewer = getViewer();
    const canvas = await getCanvas();
    fireEvent.mouseDown(canvas, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.mouseMove(document, { button: 0, clientX: 12, clientY: 11 });
    fireEvent.mouseUp(document, { button: 0 });
    fireEvent.click(viewer);
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });
});

describe('ImageViewer · 同一批图翻看', () => {
  test('上一张 / 下一张切换计数，且换图后变换复位', async () => {
    const images = [
      { path: imgPath(), name: '图一.png' },
      { path: imgPath(), name: '图二.png' },
    ];
    renderViewer({ images });
    const canvas = await getCanvas();

    fireEvent.click(screen.getByRole('button', { name: '放大' }));
    await waitFor(() => {
      expect(screen.getByText('125%')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: '下一张' }));
    await waitFor(() => {
      expect(screen.getByText('2 / 2')).toBeInTheDocument();
    });
    // 换图后回到适应窗口
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(canvas.style.transform).toContain('scale(1)');

    fireEvent.click(screen.getByRole('button', { name: '上一张' }));
    await waitFor(() => {
      expect(screen.getByText('1 / 2')).toBeInTheDocument();
    });
  });

  test('键盘左右方向键翻看同一批图', async () => {
    const images = [
      { path: imgPath(), name: '图一.png' },
      { path: imgPath(), name: '图二.png' },
    ];
    renderViewer({ images });
    await getCanvas();

    fireEvent.keyDown(document, { key: 'ArrowRight' });
    await waitFor(() => {
      expect(screen.getByText('2 / 2')).toBeInTheDocument();
    });
  });
});
