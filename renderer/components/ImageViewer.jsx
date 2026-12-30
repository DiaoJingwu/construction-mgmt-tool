import React, { useState, useEffect, useCallback, useRef, useReducer } from 'react';
import { IconChevronLeft, IconChevronRight, IconClose, IconPlus, IconMinus, IconRotateLeft, IconRotateRight, IconResetRing, IconDownload } from './Icons';
import { getCachedImage, cacheImage } from '../utils/imageCache';
import { useNotice } from './Toast';

const PRELOAD_ADJACENT = 1; // preload this many images ahead/behind
const ZOOM_MIN = 0.2;
const ZOOM_MAX = 8;
const ZOOM_STEP = 1.25;
const DRAG_THRESHOLD = 4; // px：超过这个位移算「拖动」，拖动后的抬手点击不关闭查看器

/** 初始（适应窗口）变换：放大倍率 1、不平移、不旋转。 */
const FIT = { scale: 1, tx: 0, ty: 0, rot: 0 };

/**
 * ImageViewer —— 全站唯一的大图查看器
 *
 * 交互（2026-12-29 定稿；2026-12-30 工具条图标化 + 单张下载）：
 *  · 滚轮缩放（0.2x ~ 8x，工具条「缩小 / 放大」图标按钮等效）+ 当前缩放比例常显；
 *  · 按住拖动平移；双击复位到适应窗口；旋转拆「向左转 / 向右转」90° 步进（左转 = +270°）；
 *  · 单张下载：「下载」图标 → 系统保存框另存一份（file:downloadAttachment，原件不动）；
 *  · 上一张 / 下一张翻看同一批图（按钮 + 左右方向键）；
 *  · 关闭手势：只认「未发生拖动，且点在图片以外的背景上」——
 *    拖图片时松手绝不关闭；键盘 Esc / 右上角 ✕ 始终可关。
 *
 * ⚠️ 看过的图不再永久留在组件 state 里：统一走共享 LRU 缓存
 *    （utils/imageCache.js，条目数 + 总体积双上限，超出淘汰最旧的）。
 * ⚠️ 变换用手写 CSS transform（translate → scale → rotate），不引第三方库。
 */
export default function ImageViewer({ images, startIndex = 0, visible, onClose }) {
  const [currentIndex, setCurrentIndex] = useState(startIndex);
  const [errors, setErrors] = useState({});      // { [path]: true }
  const [loading, setLoading] = useState(false);
  const [t, setT] = useState(FIT);               // 当前图片的缩放 / 平移 / 旋转
  const [, bump] = useReducer((x) => x + 1, 0);  // 缓存写入后触发重绘
  const [, setNotice] = useNotice();              // 下载失败等非阻塞反馈（Toast 统一入口）
  const inFlight = useRef(new Set());
  const dialogRef = useRef(null);
  const overlayRef = useRef(null);   // 挂非被动 wheel 监听
  const dragRef = useRef(null);      // { x, y, tx, ty } 按下时的锚点
  const draggedRef = useRef(false);  // 本次 pointer 序列是否发生了真实拖动

  // 用原生 <dialog> 承载预览：showModal 会进入 top layer，
  // 层级永远高于 astryx 弹窗；普通文档流里的浮层会被 top layer 的弹窗盖住
  // （弹窗表单里点图片，大图预览会"看不见"就是这个原因）。
  useEffect(() => {
    const el = dialogRef.current;
    if (!el || !visible) return;
    if (!el.open && typeof el.showModal === 'function') {
      el.showModal();
    }
  }, [visible]);

  // Reset index when viewer opens with new images
  useEffect(() => {
    if (visible) {
      const idx = Math.max(0, Math.min(startIndex, images.length - 1));
      setCurrentIndex(idx);
      setErrors({});
      setLoading(false);
      setT(FIT);
    }
  }, [visible, images, startIndex]);

  // 翻看另一张图 → 复位变换（每张图从适应窗口开始）
  useEffect(() => {
    setT(FIT);
  }, [currentIndex]);

  const loadImage = useCallback(async (path) => {
    if (!path) return;
    if (getCachedImage(path)) {
      bump();
      return;
    }
    if (inFlight.current.has(path)) return;
    inFlight.current.add(path);
    try {
      const result = await window.api.file.readFile(path);
      if (result && result.data) {
        const ext = (result.ext || '.jpg').replace('.', '');
        cacheImage(path, `data:image/${ext};base64,${result.data}`);
        bump();
      } else {
        setErrors(prev => ({ ...prev, [path]: true }));
      }
    } catch {
      setErrors(prev => ({ ...prev, [path]: true }));
    } finally {
      inFlight.current.delete(path);
    }
  }, []);

  // Load current image
  useEffect(() => {
    if (!visible || !images.length) return;
    const path = images[currentIndex]?.path;
    if (!path) return;

    if (getCachedImage(path)) {
      setLoading(false);
      return;
    }
    if (errors[path]) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    loadImage(path).then(() => {
      if (!cancelled) setLoading(false);
    });

    return () => { cancelled = true; };
  }, [visible, currentIndex, images, errors, loadImage]);

  // Preload adjacent images
  useEffect(() => {
    if (!visible || images.length <= 1) return;
    for (let i = -PRELOAD_ADJACENT; i <= PRELOAD_ADJACENT; i++) {
      if (i === 0) continue;
      const idx = currentIndex + i;
      if (idx >= 0 && idx < images.length) {
        const path = images[idx]?.path;
        if (path && !getCachedImage(path) && !errors[path]) {
          loadImage(path);
        }
      }
    }
  }, [visible, currentIndex, images, errors, loadImage]);

  const zoomBy = useCallback((factor) => {
    setT(prev => {
      const next = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, prev.scale * factor));
      return next === prev.scale ? prev : { ...prev, scale: next };
    });
  }, []);

  // 旋转拆两按钮（2026-12-30 定稿）：右转 = +90°，左转 = +270°（等效 -90°）
  const rotateRight = useCallback(() => {
    setT(prev => ({ ...prev, rot: (prev.rot + 90) % 360 }));
  }, []);
  const rotateLeft = useCallback(() => {
    setT(prev => ({ ...prev, rot: (prev.rot + 270) % 360 }));
  }, []);

  const resetTransform = useCallback(() => setT(FIT), []);

  // 单张下载：复用 file:downloadAttachment 通道（主进程弹系统保存框，默认文件名 =
  // 原图名，data 目录原件不动）。取消返回 null → 静默；失败 → 悬浮提醒，不弹窗不卡死。
  const handleDownload = useCallback(async () => {
    const cur = images[currentIndex];
    if (!cur || !cur.path) return;
    try {
      await window.api.file.downloadAttachment({
        filePath: cur.path,
        defaultName: cur.name || undefined,
      });
    } catch (e) {
      setNotice({ type: 'danger', text: '下载失败: ' + (e.message || e) });
    }
  }, [images, currentIndex]);

  // 滚轮缩放：非被动监听（React onWheel 在 document 层是 passive 的，
  //  preventDefault 不生效会连页面一起滚）—— 手动挂到查看器元素上。
  useEffect(() => {
    if (!visible) return;
    const el = overlayRef.current;
    if (!el) return;
    const onWheel = (e) => {
      e.preventDefault();
      zoomBy(e.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [visible, zoomBy]);

  // Keyboard navigation
  useEffect(() => {
    if (!visible) return;
    const handleKey = (e) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft') {
        setCurrentIndex(prev => Math.max(0, prev - 1));
      } else if (e.key === 'ArrowRight') {
        setCurrentIndex(prev => Math.min(images.length - 1, prev + 1));
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [visible, images.length, onClose]);

  // --- 拖动平移（鼠标事件：桌面 App 场景；document 级监听让出框也能继续拖）---
  const handleMouseDown = (e) => {
    if (e.button !== 0) return;
    dragRef.current = { x: e.clientX, y: e.clientY, tx: t.tx, ty: t.ty };
    draggedRef.current = false;
    e.preventDefault();
  };
  useEffect(() => {
    if (!visible) return undefined;
    const onMove = (e) => {
      const d = dragRef.current;
      if (!d) return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (!draggedRef.current && Math.sqrt(dx * dx + dy * dy) < DRAG_THRESHOLD) return;
      draggedRef.current = true;
      setT(prev => ({ ...prev, tx: d.tx + dx, ty: d.ty + dy }));
    };
    const onUp = () => { dragRef.current = null; };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    return () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };
  }, [visible]);

  // 背景点击关闭（只在「点在背景自身 + 没发生过拖动」时）：
  // 拖图片时松手落在哪儿都不关闭；点在图片 / 工具条上也不关闭。
  const handleOverlayClick = (e) => {
    if (e.target !== e.currentTarget) return;
    if (draggedRef.current) {
      draggedRef.current = false;
      return;
    }
    onClose();
  };

  if (!visible || !images.length) return null;

  const currentPath = images[currentIndex]?.path;
  const imageUrl = currentPath ? getCachedImage(currentPath) : null;
  const hasError = currentPath ? errors[currentPath] : false;
  const hasMultiple = images.length > 1;
  const isFit = t.scale === FIT.scale && t.tx === 0 && t.ty === 0 && t.rot === 0;

  const goPrev = () => setCurrentIndex(prev => Math.max(0, prev - 1));
  const goNext = () => setCurrentIndex(prev => Math.min(images.length - 1, prev + 1));

  return (
    <dialog
      ref={(el) => { dialogRef.current = el; overlayRef.current = el; }}
      className="image-viewer-overlay"
      aria-label="图片预览"
      onClick={handleOverlayClick}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
    >
      <button
        className="image-viewer-close"
        onClick={(e) => { e.stopPropagation(); onClose(); }}
        aria-label="关闭"
      >
        <IconClose size={16} />
      </button>

      {hasMultiple && (
        <div className="image-viewer-counter">
          {currentIndex + 1} / {images.length}
        </div>
      )}

      {hasMultiple && (
        <button
          className="image-viewer-nav image-viewer-nav-prev"
          onClick={(e) => { e.stopPropagation(); goPrev(); }}
          disabled={currentIndex === 0}
          aria-label="上一张"
        ><IconChevronLeft size={22} /></button>
      )}

      {hasMultiple && (
        <button
          className="image-viewer-nav image-viewer-nav-next"
          onClick={(e) => { e.stopPropagation(); goNext(); }}
          disabled={currentIndex === images.length - 1}
          aria-label="下一张"
        ><IconChevronRight size={22} /></button>
      )}

      <div className="image-viewer-stage" onClick={(e) => e.stopPropagation()}>
        {loading && !imageUrl && !hasError ? (
          <div className="image-viewer-loader">加载中...</div>
        ) : hasError ? (
          <div className="image-viewer-error">
            图片加载失败
            {images[currentIndex]?.name && (
              <div className="image-viewer-error-detail">{images[currentIndex].name}</div>
            )}
          </div>
        ) : imageUrl ? (
          <div
            className="image-viewer-canvas"
            style={{ transform: `translate(${t.tx}px, ${t.ty}px) scale(${t.scale}) rotate(${t.rot}deg)` }}
            onMouseDown={handleMouseDown}
            onDoubleClick={resetTransform}
          >
            <img
              className="image-viewer-img"
              src={imageUrl}
              alt={images[currentIndex]?.name || ''}
              draggable={false}
            />
          </div>
        ) : null}
      </div>

      {/* 查看器工具条（2026-12-30 图标化定稿）：细线描边图标 + aria-label + title 中文 tooltip。
          顺序：缩小｜比例｜放大 ‖ 左转｜右转 ‖ 复位｜下载（下载紧贴旋转旁）。
          「不新增图标」的明文豁免仅限本工具条；每钮带 tooltip 供键盘/读屏与悬停识别。 */}
      <div
        className="image-viewer-toolbar"
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" onClick={() => zoomBy(1 / ZOOM_STEP)} disabled={t.scale <= ZOOM_MIN} aria-label="缩小" title="缩小"><IconMinus size={18} /></button>
        <span className="image-viewer-zoom" aria-live="polite">{Math.round(t.scale * 100)}%</span>
        <button type="button" onClick={() => zoomBy(ZOOM_STEP)} disabled={t.scale >= ZOOM_MAX} aria-label="放大" title="放大"><IconPlus size={18} /></button>
        <span className="image-viewer-sep" aria-hidden="true" />
        <button type="button" onClick={rotateLeft} aria-label="向左转" title="向左转"><IconRotateLeft size={18} /></button>
        <button type="button" onClick={rotateRight} aria-label="向右转" title="向右转"><IconRotateRight size={18} /></button>
        <span className="image-viewer-sep" aria-hidden="true" />
        <button type="button" onClick={resetTransform} disabled={isFit} aria-label="复位" title="复位"><IconResetRing size={18} /></button>
        <button type="button" onClick={handleDownload} disabled={!currentPath || hasError} aria-label="下载" title="下载"><IconDownload size={18} /></button>
      </div>
    </dialog>
  );
}
