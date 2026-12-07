import React from 'react';

/**
 * PageHeader — 工作区顶部的白底页面标题栏
 *
 * 结构：左侧页面标题（h2，保持标题语义）+ 可选副标题，右侧操作区插槽。
 * 由各页面自行渲染在工作区内，随工作区一起滚动（position: sticky 吸顶）。
 */
export default function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="page-header">
      <div className="page-header-title">
        {typeof title === 'string' ? <h2 className="page-title">{title}</h2> : title}
        {subtitle ? <span className="page-header-subtitle">{subtitle}</span> : null}
      </div>
      {actions ? <div className="page-header-actions">{actions}</div> : null}
    </div>
  );
}
