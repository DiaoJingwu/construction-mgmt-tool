import React from 'react';
import { IconButton as AstryxIconButton } from '@astryxdesign/core/IconButton';

/**
 * IconButton — 项目图标按钮（基于 astryx 官方 IconButton）
 *
 * 用途：表格行内的图标操作（编辑 / 删除 / 复制）——
 *   这些按钮没有可见文案，图标本身是唯一的视觉锚点。
 *
 * 兼容点：
 *   · astryx 的 IconButton 强制 isIconOnly，label 只作 aria-label；
 *     调用方必须给 label（无障碍名），可见图标走 icon 属性；
 *   · 项目图标是自有 SVG（renderer/components/Icons.jsx），
 *     直接作为 icon 传入即可 —— astryx 只负责外框与尺寸；
 *   · 原生 title 属性照旧透传（astryx 的 tooltip 会改 DOM，
 *     项目里 title= 用得很多，本轮不改）；
 *   · 禁用态同时给原生 disabled 与 aria-disabled（与 ui/Button 一致）。
 */
export default function IconButton({
  icon,
  label,
  variant = 'ghost',
  size = 'sm',
  disabled = false,
  className = '',
  ...rest
}) {
  const classes = ['ui-icon-btn', size === 'sm' ? 'ui-icon-btn-sm' : 'ui-icon-btn-md', className]
    .filter(Boolean)
    .join(' ');

  return (
    <AstryxIconButton
      {...rest}
      icon={icon}
      label={label}
      variant={variant}
      size={size}
      isDisabled={disabled}
      disabled={disabled ? true : undefined}
      className={classes}
    />
  );
}
