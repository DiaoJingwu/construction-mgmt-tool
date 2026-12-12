/**
 * RecordTable —— 记录列表（表格）通用件
 *
 * 发货 / 安装 / 外协的记录原来是「单据卡片」，纵向占空间。
 * 改成表格后有三件事必须统一，否则三个页面各写一遍必然走样：
 *
 *   1. 列宽按比例：colgroup 里写百分比 + table-layout: fixed，
 *      容器变宽变窄各列按比例伸缩，不会出现横向溢出或列错位；
 *   2. 长文本单行省略号截断：.cell-text 强制 nowrap + ellipsis，
 *      **不撑高行高、不拉宽列宽**（超长内容往列外溢出会被裁掉）；
 *   3. 悬停浮层看全文：TruncatedText 用 portal 渲染浮层，
 *      不受表格容器 overflow 裁剪，能换行显示完整内容。
 */

import React, { useCallback, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** 超过这个字数就认为「可能有全文要看」，悬停时给浮层（不依赖布局测量）。 */
const TOOLTIP_MIN_LENGTH = 12;

/**
 * 记录表格。
 *
 * @param {Array<{key?: string, title: string, width: string, align?: 'left'|'right'}>} columns
 *        width 用百分比字符串（如 '14%'），列宽比例即由这里决定。
 * @param {React.ReactNode} children  <tbody> 内容（一般是若干 <tr>）。
 */
export function RecordTable({ columns, children, className = '', testId }) {
  return (
    <div className={`record-table-wrap ${className}`.trim()}>
      <table className="record-table" data-testid={testId}>
        <colgroup>
          {columns.map((col, i) => (
            <col key={col.key || i} style={{ width: col.width }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {columns.map((col, i) => (
              <th
                key={col.key || i}
                scope="col"
                className={col.align === 'right' ? 'col-right' : undefined}
              >
                {col.title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/**
 * 单行截断文本 + 悬停浮层提示。
 *
 * 只有**真的被截断**（scrollWidth > clientWidth）时才弹浮层，
 * 短文本不打扰用户；浮层用 portal 挂到 body，避免被表格容器裁掉。
 */
export function TruncatedText({ text, className = '', placeholder = '—' }) {
  const [tip, setTip] = useState(null);
  const ref = useRef(null);

  const handleEnter = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    // 被截断 → 提示；字数够长 → 也提示（列再宽也可能只显示一半）
    const overflow = el.scrollWidth > el.clientWidth + 1;
    if (!overflow && String(text).length <= TOOLTIP_MIN_LENGTH) return;
    const rect = el.getBoundingClientRect();
    const margin = 140;
    const left = Math.min(
      Math.max(rect.left + rect.width / 2, margin),
      Math.max(margin, window.innerWidth - margin)
    );
    // 下方空间不够就翻到上方
    const flip = rect.bottom + 96 > window.innerHeight && rect.top > 96;
    setTip({
      text: String(text),
      top: flip ? rect.top - 8 : rect.bottom + 8,
      left,
    });
  }, [text]);

  const handleLeave = useCallback(() => setTip(null), []);

  const isEmpty = text === null || text === undefined || text === '';
  const content = isEmpty ? placeholder : String(text);

  return (
    <>
      <span
        ref={ref}
        className={`cell-text ${className}`.trim()}
        onMouseEnter={handleEnter}
        onMouseLeave={handleLeave}
      >
        {content}
      </span>
      {tip && createPortal(
        <div
          className="cell-tooltip"
          role="tooltip"
          style={{ top: `${tip.top}px`, left: `${tip.left}px` }}
        >
          {tip.text}
        </div>,
        document.body
      )}
    </>
  );
}

export default RecordTable;
