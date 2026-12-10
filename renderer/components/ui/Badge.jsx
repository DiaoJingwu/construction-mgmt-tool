import React from 'react';
import { Badge as AstryxBadge } from '@astryxdesign/core/Badge';

/**
 * Badge — 项目状态标签（基于 astryx 官方 Badge）
 *
 * 项目既有 .tag / .tag-green / .tag-orange / .tag-gray 类名被测试钉死
 * （scenario-2.8 直接断言 className 里含 tag-green 等），
 * 因此这里保留这些类名，同时用 astryx 的 data-variant 承载语义色。
 */
const VARIANT_MAP = {
  green: 'success',
  success: 'success',
  orange: 'warning',
  yellow: 'warning',
  warning: 'warning',
  gray: 'neutral',
  neutral: 'neutral',
  blue: 'info',
  info: 'info',
  red: 'error',
  error: 'error',
};

export default function Badge({ variant = 'neutral', label, children, className = '', ...rest }) {
  const classes = ['tag', `tag-${variant}`, className].filter(Boolean).join(' ');
  return (
    <AstryxBadge
      {...rest}
      label={children != null ? children : label}
      variant={VARIANT_MAP[variant] || 'neutral'}
      className={classes}
    />
  );
}
