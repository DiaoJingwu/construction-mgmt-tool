import React from 'react';
import { Theme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';

/**
 * AppTheme — astryx 主题包裹层
 *
 * astryx 的组件把品牌色 / 圆角 / 字体等令牌写在 Theme 的作用域里，
 * 没有 Theme 时组件会退回到 core 的内置默认值（近黑主色 + 另一套圆角），
 * 与项目既有视觉不一致。所以 Theme 必须挂在应用根部。
 *
 * - theme={neutralTheme}：官方中性主题包（@astryxdesign/theme-neutral）
 * - mode="light"：本轮明确不做暗色模式（用户已确认），固定浅色。
 *
 * 注意：astryx 的 Theme 会把 data-theme / data-astryx-theme 写到 <html>，
 * 并用 display:contents 的包裹层（不产生布局盒），对现有 .app 骨架无影响。
 */
export default function AppTheme({ children }) {
  return (
    <Theme theme={neutralTheme} mode="light">
      {children}
    </Theme>
  );
}
