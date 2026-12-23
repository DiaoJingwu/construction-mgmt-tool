/**
 * useFloatingPosition —— 浮层（菜单 / 气泡确认）的定位与翻转
 *
 * 为什么单独抽一个 hook：凡是「锚在某个按钮旁弹出」的浮层，定位规则都一样
 * （默认向下、水平方向与触发按钮对齐、下方空间不足时向上翻转、不被视口裁切），
 * 目前卡片「…」更多菜单用它（后续若有别的锚点浮层，照同一套规则接）。
 *
 * 定位算法（视口坐标，浮层渲染在 document.body 上，position: fixed）：
 *   1. 垂直：默认向下（锚点下沿 + gap）；下方剩余空间放不下时翻转到上方
 *      （锚点上沿 - gap - 浮层高度）；两下都不够时取能露出的那一侧并夹到视口内。
 *   2. 水平：align='end' 表示**右边缘与锚点右边缘对齐**（菜单 / 气泡都用这个），
 *      align='start' 表示左边缘对齐；之后再夹到视口内，保证不被裁切。
 *   3. 锚点既可以是活的 DOM 元素（每次测量都重新取 rect，滚动时跟随），
 *      也可以是一次性快照的 rect（触发元素即将消失时用，例如卡片菜单项）。
 */

import { useLayoutEffect, useRef, useState } from 'react';

/** 浮层与锚点之间的间距（px）。 */
export const FLOATING_GAP = 8;

/** 浮层与视口边缘的最小留白（px）。 */
export const FLOATING_VIEWPORT_PADDING = 8;

/** 把锚点统一成 rect：DOM 元素实时测量，快照直接用。 */
export function resolveAnchorRect(anchor) {
  if (!anchor) return null;
  if (typeof anchor.getBoundingClientRect === 'function') return anchor.getBoundingClientRect();
  return anchor;
}

/**
 * 计算浮层位置。
 * @param {{left:number,top:number,right:number,bottom:number}} anchorRect
 * @param {{width:number,height:number}} size 浮层自身尺寸
 * @param {{width:number,height:number}} viewport 视口尺寸
 * @param {'start'|'end'} align 水平对齐方式
 */
export function computeFloatingPosition(anchorRect, size, viewport, align = 'end') {
  const pad = FLOATING_VIEWPORT_PADDING;
  const gap = FLOATING_GAP;
  const vw = viewport.width;
  const vh = viewport.height;

  const spaceBelow = vh - anchorRect.bottom;
  const spaceAbove = anchorRect.top;
  const fitsBelow = spaceBelow >= size.height + gap + pad;
  const fitsAbove = spaceAbove >= size.height + gap + pad;

  let placement;
  if (fitsBelow) placement = 'down';
  else if (fitsAbove) placement = 'up';
  else placement = spaceBelow >= spaceAbove ? 'down' : 'up';

  let top =
    placement === 'down'
      ? anchorRect.bottom + gap
      : anchorRect.top - gap - size.height;
  top = Math.min(Math.max(top, pad), Math.max(pad, vh - size.height - pad));

  let left = align === 'start' ? anchorRect.left : anchorRect.right - size.width;
  left = Math.min(Math.max(left, pad), Math.max(pad, vw - size.width - pad));

  return { top, left, placement };
}

/**
 * 浮层定位 hook。
 * @param {boolean} open 浮层是否打开
 * @param {object} anchor 锚点：DOM 元素 或 rect 快照
 * @param {'start'|'end'} align 水平对齐方式
 * @returns {{panelRef: object, position: object|null}}
 */
export default function useFloatingPosition(open, anchor, align = 'end') {
  const panelRef = useRef(null);
  const [position, setPosition] = useState(null);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return undefined;
    }
    const measure = () => {
      const panel = panelRef.current;
      const anchorRect = resolveAnchorRect(anchor);
      if (!panel || !anchorRect) return;
      const rect = panel.getBoundingClientRect();
      const size = {
        width: rect.width || panel.offsetWidth || 0,
        height: rect.height || panel.offsetHeight || 0,
      };
      setPosition(
        computeFloatingPosition(
          anchorRect,
          size,
          { width: window.innerWidth, height: window.innerHeight },
          align
        )
      );
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, anchor, align]);

  return { panelRef, position };
}