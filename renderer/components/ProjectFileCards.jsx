/**
 * ProjectFileCards —— 项目文件的**卡片视图**（飞书云盘式网格卡）
 *
 * 为什么独立成一个组件：通用表格 DataTable 只管表格（表头 / 列宽拖拽 / 复选框 /
 * 省略号浮层 / 行点击），卡片是另一种形态，塞进去会把那个组件变成「什么都能装」。
 *
 * 卡片结构（自上而下）：
 *   · 上半块**预览区**：固定高度、浅灰底、居中放**类型图标**（统一大图标，
 *     不做真实缩略图 —— 用户已明确选择）；**勾选框固定在预览区右上角**（悬停显现）；
 *     **收藏星标固定在预览区左上角**（实机反馈去重：卡面只留这一处星标）。
 *     未收藏悬停显现空心星，已收藏常显实心星；点击即切换收藏（不触发打开）。
 *   · 下半条**信息栏**：左边＝类型小图标 ＋ 文件名 ＋ 次要行「文件大小 · 上传时间」；
 *     右下角＝「…」更多操作按钮（收藏入口 = 左上角星标 + 菜单项，共两处，不再有三个）。
 *
 * 交互：
 *   · 整卡可点＝打开文件（点空白处或文件名）；
 *   · 点勾选框 / 点 ⭐ / 点「…」/ 点操作列按钮 **都不触发打开**（各自 stopPropagation）；
 *   · 「…」菜单＝收藏 / 取消收藏、导出、删除。
 *
 * ⚠️ 归档项目（readOnly）下不显示删除入口（写操作另在主进程被守卫拦）。
 *
 * 「…」菜单的定位（2026-12-23 实机反馈修）：
 *   之前菜单用 absolute + bottom:calc(100%) 一律往上/往左弹，整块压在卡片自己的
 *   信息栏与文件名上（用户原话「不要往左上，要往右下」）。现在改成：
 *   · 菜单用 **portal 渲染到 document.body + position: fixed** —— 卡片有
 *     overflow:hidden，留在卡片内会被裁掉；
 *   · 定位交给共用 hook `useFloatingPosition`：**默认向下**、**右边缘与「…」按钮
 *     右边缘对齐**；下方空间不足时向上翻转，但水平方向仍保持右对齐。
 *
 * 同时只允许一个菜单打开：菜单的开关状态由本组件统一持有（openMenuId），
 * 打开另一张卡片的菜单会把前一个收起。
 */

import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import Checkbox from './ui/Checkbox';
import { IconFileText, IconNote, IconPackage, IconToolbox, IconStar, IconStarFilled, IconMore } from './Icons';
import { formatFileSize } from '../utils/formatFileSize';
import useFloatingPosition from '../hooks/useFloatingPosition';

/** 文件类型 → 图标 + 色块类名（PDF / Word / Excel / PPT）。 */
const TYPE_META = {
  pdf: { Icon: IconFileText, cls: 'file-type-pdf', label: 'PDF' },
  word: { Icon: IconNote, cls: 'file-type-word', label: 'Word' },
  excel: { Icon: IconPackage, cls: 'file-type-excel', label: 'Excel' },
  ppt: { Icon: IconToolbox, cls: 'file-type-ppt', label: 'PPT' },
};

/** 取类型元信息；未知类型给一个通用文件图标。 */
function typeMeta(fileType) {
  return TYPE_META[fileType] || { Icon: IconFileText, cls: 'file-type-other', label: '文件' };
}

/** 上传时间（created_at 的日期部分）。 */
function formatDate(createdAt) {
  return String(createdAt || '').slice(0, 10) || '—';
}

/**
 * 卡片内联的「…」更多操作菜单。
 *
 * 仓库里没有现成的菜单封装（astryx 有 DropdownMenu / MoreMenu，但本项目只封装了
 * Button / Badge / Checkbox / EmptyState / IconButton / Modal / Selector / TextField /
 * AppTheme 九个），所以这里按项目既有约定自绘一个轻量菜单：
 *   · portal 到 document.body，fixed 定位（向下展开、右边缘对齐，必要时向上翻转）；
 *   · 点外部 / 按 Esc 关掉；
 *   · 菜单项纯文字（按钮文案治理：不带符号字符、不带图标）。
 *
 * @param {object} props
 * @param {string} props.label 「…」按钮的无障碍名
 * @param {Array} props.items 菜单项：{ key, label, danger?, onClick() }
 * @param {boolean} props.open 是否展开（由父组件统一管理，保证同时只开一个）
 * @param {Function} props.onToggle 展开/收起切换
 */
function MoreMenu({ label, items, open, onToggle }) {
  const btnRef = useRef(null);
  const panelRef = useRef(null);
  const anchor = btnRef.current;
  const { panelRef: floatRef, position } = useFloatingPosition(open, anchor, 'end');

  // 点外部空白处关闭；Esc 关闭
  useEffect(() => {
    if (!open) return undefined;
    const onDocDown = (e) => {
      if (btnRef.current && btnRef.current.contains(e.target)) return;
      if (panelRef.current && panelRef.current.contains(e.target)) return;
      onToggle(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') onToggle(false);
    };
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onToggle]);

  const style = position
    ? { top: position.top + 'px', left: position.left + 'px' }
    : { top: '0px', left: '0px', visibility: 'hidden' };

  return (
    <span className="file-card-more">
      <button
        type="button"
        className="file-card-more-btn"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        ref={btnRef}
        onClick={(e) => {
          e.stopPropagation();
          onToggle(!open);
        }}
      >
        <IconMore size={16} />
      </button>
      {open
        && createPortal(
          <div
            className="file-card-menu"
            role="menu"
            data-testid="file-card-menu"
            data-placement={position ? position.placement : 'down'}
            ref={(el) => {
              panelRef.current = el;
              floatRef.current = el;
            }}
            style={style}
            onClick={(e) => e.stopPropagation()}
          >
            {items.map((item) => (
              <button
                key={item.key}
                type="button"
                role="menuitem"
                className={'file-card-menu-item' + (item.danger ? ' is-danger' : '')}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggle(false);
                  item.onClick();
                }}
              >
                {item.label}
              </button>
            ))}
          </div>,
          document.body
        )}
    </span>
  );
}

export default function ProjectFileCards({
  files = [],
  selectedIds = new Set(),
  onToggle,
  onOpen,
  onToggleFavorite,
  onDelete,
  onExport,
  readOnly = false,
  testId = 'project-files-cards',
}) {
  // 同时只允许一个「…」菜单展开（打开另一个卡片时前一个自动收起）
  const [openMenuId, setOpenMenuId] = useState(null);

  if (!files.length) {
    return (
      <div className="empty-state" data-testid={testId + '-empty'}>
        <p>暂无项目文件</p>
      </div>
    );
  }

  return (
    <div className="file-card-grid" data-testid={testId}>
      {files.map((file) => {
        const meta = typeMeta(file.file_type);
        const TypeIcon = meta.Icon;
        const isChecked = selectedIds.has(file.id);
        const isFavorite = !!Number(file.is_favorite);
        const menuItems = [
          {
            key: 'favorite',
            label: isFavorite ? '取消收藏' : '收藏',
            onClick: () => onToggleFavorite && onToggleFavorite(file),
          },
          {
            key: 'export',
            label: '导出',
            onClick: () => onExport && onExport(file),
          },
        ];
        if (!readOnly) {
          menuItems.push({
            key: 'delete',
            label: '删除',
            danger: true,
            onClick: () => onDelete && onDelete(file),
          });
        }

        return (
          <div
            key={file.id}
            className={'file-card' + (isChecked ? ' is-checked' : '')}
            data-testid={'file-card-' + file.id}
            role="button"
            tabIndex={0}
            onClick={() => onOpen && onOpen(file)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onOpen && onOpen(file);
              }
            }}
          >
            {/* 上半块预览区：类型图标（统一大图标）+ 右上角勾选框 */}
            <div className="file-card-preview">
              <span className={'file-card-type ' + meta.cls} title={meta.label}>
                <TypeIcon size={40} />
              </span>
              <span className="file-card-check" onClick={(e) => e.stopPropagation()}>
                <Checkbox
                  checked={isChecked}
                  onChange={(e) => onToggle && onToggle(file.id, e.target.checked)}
                  label={'选择文件 ' + file.file_name}
                />
              </span>
              {!readOnly ? (
                <button
                  type="button"
                  className={'file-card-star file-card-star-preview' + (isFavorite ? ' is-on' : '')}
                  aria-label={isFavorite ? '取消收藏' : '收藏'}
                  aria-pressed={isFavorite}
                  title={isFavorite ? '取消收藏' : '收藏'}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleFavorite && onToggleFavorite(file);
                  }}
                  // Enter/Space 的 keydown 不得冒泡到卡片（否则触发卡片打开）
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
                  }}
                >
                  {isFavorite ? <IconStarFilled size={14} /> : <IconStar size={14} />}
                </button>
              ) : (
                isFavorite && (
                  <span className="file-card-star-mark" title="已收藏">
                    <IconStarFilled size={14} />
                  </span>
                )
              )}
            </div>

            {/* 下半条信息栏：左＝类型小图标 + 文件名 + 次要行；右下动作区只留「…」 */}
            <div className="file-card-info">
              <span className={'file-card-type-sm ' + meta.cls} title={meta.label}>
                <TypeIcon size={14} />
              </span>
              <span className="file-card-name" title={file.file_name}>
                {file.file_name}
              </span>
              <span className="file-card-meta">
                {formatFileSize(file.file_size)} · {formatDate(file.created_at)}
              </span>
            </div>
            {/* 右下角只留「…」；收藏开关在预览区左上角（避免卡面出现两个星标） */}
            <div className="file-card-actions" onClick={(e) => e.stopPropagation()}>
              <MoreMenu
                label={'更多操作 ' + file.file_name}
                items={menuItems}
                open={openMenuId === file.id}
                onToggle={(next) => setOpenMenuId(next ? file.id : null)}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}