import React from 'react';
import { Button as AstryxButton } from '@astryxdesign/core/Button';

/**
 * Button — 项目按钮（基于 astryx 官方 Button）
 *
 * astryx Button 的能力映射到项目既有语义：
 *   variant: primary / secondary / ghost / danger(→destructive)
 *   size:    sm / md
 *   loading: → isLoading（显示 spinner、aria-busy，且不会吞掉焦点）
 *   disabled:→ isDisabled
 *
 * 兼容点：
 *   · 项目 CSS 用 .btn / .btn-primary / .btn-sm / .btn-danger 做视觉与测试锚点，
 *     这里把语义映射成 astryx 的 data-variant / data-size，同时保留这些类名，
 *     让既有断言（如 button.btn-primary）继续成立；
 *   · astryx 的 label 是「无障碍名」，必须是 string；可见内容走 children。
 *     因此 label 传字符串、children 传任意 ReactNode，两者相同也不影响渲染。
 */
const VARIANT_MAP = {
  primary: 'primary',
  secondary: 'secondary',
  ghost: 'ghost',
  danger: 'destructive',
  destructive: 'destructive',
};

const CLASS_MAP = {
  primary: 'btn-primary',
  secondary: '',
  ghost: '',
  danger: 'btn-danger',
  destructive: 'btn-danger',
};

export default function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  disabled = false,
  label,
  children,
  className = '',
  type = 'button',
  ...rest
}) {
  const astryxVariant = VARIANT_MAP[variant] || 'secondary';
  const astryxSize = size === 'sm' ? 'sm' : 'md';
  const visible = children != null ? children : label;

  // astryx 要求 label 为非空 string：优先用调用方给的 label，
  // 否则退到可见文案（必须是字符串），最后兜底空串。
  const accessibleName =
    typeof label === 'string' && label.trim() !== ''
      ? label
      : typeof visible === 'string'
        ? visible
        : '';

  const classes = ['btn', CLASS_MAP[variant] || '', size === 'sm' ? 'btn-sm' : '', className]
    .filter(Boolean)
    .join(' ');

  return (
    <AstryxButton
      {...rest}
      type={type}
      label={accessibleName}
      variant={astryxVariant}
      size={astryxSize}
      isLoading={loading}
      isDisabled={disabled}
      // 原生 disabled 属性（第二阶段补）：astryx 只给 aria-disabled（保持焦点可达），
      // 而项目里大量断言用 jest-dom 的 toBeDisabled() —— 它只认原生 disabled 属性。
      // 两个一起给：aria-disabled 保留可读性，disabled 让断言与原生语义同时成立。
      // 注意：href 形态渲染成 <a>，那里不能挂 disabled（无障碍反模式）。
      disabled={disabled && !rest.href ? true : undefined}
      className={classes}
    >
      {visible}
    </AstryxButton>
  );
}
