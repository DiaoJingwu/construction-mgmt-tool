import React from 'react';
import { EmptyState as AstryxEmptyState } from '@astryxdesign/core/EmptyState';

/**
 * EmptyState — 项目空状态（基于 astryx 官方 EmptyState）
 *
 * 兼容点：
 *   · 项目既有 .empty-state 类名被测试钉死（scenario-3.1 用 closest('.empty-state')
 *     找容器），所以这个类名必须留在根节点上；
 *   · astryx 把标题渲染成 <h3 class="astryx-empty-state-title">，
 *     文案本身不变，只是标签从 <p> 换成 <h3>；
 *   · 尺寸 / 留白由 styles/astryx-theme.css 的 data-dense 压样式负责
 *     （astryx 默认是大标题 + 大留白，本项目是紧凑型仪表盘）。
 */
export default function EmptyState({
  title,
  description,
  icon,
  actions,
  compact = false,
  className = '',
  ...rest
}) {
  const classes = ['empty-state', 'ui-empty-state', className].filter(Boolean).join(' ');

  return (
    <AstryxEmptyState
      {...rest}
      title={title}
      description={description}
      icon={icon}
      actions={actions}
      isCompact={compact}
      headingLevel={3}
      className={classes}
    />
  );
}
