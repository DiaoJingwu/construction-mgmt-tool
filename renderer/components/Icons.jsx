import React from 'react';

/**
 * 统一图标集：全部为内联 SVG，1.5px 描边、24 视窗、currentColor。
 * 用途：替代 emoji 作为结构性图标（保证跨平台一致、可主题化、可读屏）。
 */

const base = {
  viewBox: '0 0 24 24',
  xmlns: 'http://www.w3.org/2000/svg',
  'aria-hidden': 'true',
  focusable: 'false',
  // 直接写入呈现属性：图标在任意容器里都保持「描边 + currentColor」，
  // 不依赖外层 .icon 类的 CSS 规则。
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
};

function Svg({ children, size = 16 }) {
  return (
    <svg {...base} width={size} height={size}>
      {children}
    </svg>
  );
}

export function IconSearch({ size }) {
  return (
    <Svg size={size}>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </Svg>
  );
}

export function IconPlus({ size }) {
  return (
    <Svg size={size}>
      <path d="M12 5v14M5 12h14" />
    </Svg>
  );
}

export function IconClose({ size }) {
  return (
    <Svg size={size}>
      <path d="M6 6l12 12M18 6L6 18" />
    </Svg>
  );
}

export function IconEye({ size }) {
  return (
    <Svg size={size}>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="3" />
    </Svg>
  );
}

export function IconPencil({ size }) {
  return (
    <Svg size={size}>
      <path d="M4 20h4l10-10a2.5 2.5 0 0 0-3.5-3.5L4.5 16.5 4 20z" />
      <path d="M14.5 6.5l3 3" />
    </Svg>
  );
}

export function IconTrash({ size }) {
  return (
    <Svg size={size}>
      <path d="M4 7h16M10 11v6M14 11v6" />
      <path d="M6 7l1 12a1.5 1.5 0 0 0 1.5 1.5h7A1.5 1.5 0 0 0 17 19l1-12" />
      <path d="M9 7V4.5h6V7" />
    </Svg>
  );
}

export function IconCopy({ size }) {
  return (
    <Svg size={size}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5" />
    </Svg>
  );
}

export function IconPaperclip({ size }) {
  return (
    <Svg size={size}>
      <path d="M20 11.5l-8 8a5 5 0 0 1-7-7l8.5-8.5a3.5 3.5 0 0 1 5 5L10 17.5a2 2 0 0 1-3-3l7.5-7.5" />
    </Svg>
  );
}

export function IconDownload({ size }) {
  return (
    <Svg size={size}>
      <path d="M12 4v10" />
      <path d="M8 10.5l4 4 4-4" />
      <path d="M4 19h16" />
    </Svg>
  );
}

export function IconUpload({ size }) {
  return (
    <Svg size={size}>
      <path d="M12 20V10" />
      <path d="M8 13.5l4-4 4 4" />
      <path d="M4 5h16" />
    </Svg>
  );
}

export function IconImage({ size }) {
  return (
    <Svg size={size}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9.5" r="1.5" />
      <path d="M3.5 17l5-5 4.5 4.5 3-3 4.5 4.5" />
    </Svg>
  );
}

export function IconWrench({ size }) {
  return (
    <Svg size={size}>
      <path d="M14.5 6.5a4 4 0 0 0 5 5l-8.5 8.5a2.5 2.5 0 0 1-3.5-3.5L15.5 8a4 4 0 0 1-1-1.5z" />
    </Svg>
  );
}

export function IconAlert({ size }) {
  return (
    <Svg size={size}>
      <path d="M12 4.5l8.5 15H3.5l8.5-15z" />
      <path d="M12 10v4" />
      <path d="M12 17h.01" />
    </Svg>
  );
}

export function IconInfo({ size }) {
  return (
    <Svg size={size}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5.5" />
      <path d="M12 7.5h.01" />
    </Svg>
  );
}

export function IconChevronLeft({ size }) {
  return (
    <Svg size={size}>
      <path d="M14.5 5.5L8 12l6.5 6.5" />
    </Svg>
  );
}

export function IconChevronRight({ size }) {
  return (
    <Svg size={size}>
      <path d="M9.5 5.5L16 12l-6.5 6.5" />
    </Svg>
  );
}

export function IconFolder({ size }) {
  return (
    <Svg size={size}>
      <path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4l2 2.5h9A1.5 1.5 0 0 1 21 9v8.5A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5v-11z" />
    </Svg>
  );
}

export function IconFileText({ size }) {
  return (
    <Svg size={size}>
      <path d="M14 3H7a1.5 1.5 0 0 0-1.5 1.5v15A1.5 1.5 0 0 0 7 21h10a1.5 1.5 0 0 0 1.5-1.5V7.5L14 3z" />
      <path d="M13.5 3v4.5H18" />
      <path d="M9 12.5h6M9 16h4" />
    </Svg>
  );
}

export function IconPackage({ size }) {
  return (
    <Svg size={size}>
      <path d="M12 3l8 4.2v9.6L12 21l-8-4.2V7.2L12 3z" />
      <path d="M4 7.2l8 4.3 8-4.3" />
      <path d="M12 11.5V21" />
    </Svg>
  );
}

export function IconToolbox({ size }) {
  return (
    <Svg size={size}>
      <rect x="3" y="8" width="18" height="12" rx="2" />
      <path d="M9 8V6a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 6v2" />
      <path d="M3 13h18" />
      <path d="M11 13v2h2v-2" />
    </Svg>
  );
}

export function IconNote({ size }) {
  return (
    <Svg size={size}>
      <path d="M5 4h14v16H5z" />
      <path d="M8.5 9h7M8.5 13h7M8.5 17h4" />
    </Svg>
  );
}

export function IconCheck({ size }) {
  return (
    <Svg size={size}>
      <path d="M5 12.5l4.5 4.5L19 7" />
    </Svg>
  );
}

export function IconClock({ size }) {
  return (
    <Svg size={size}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7v5.2l3.2 2" />
    </Svg>
  );
}

/** 侧栏：总览（仪表盘） */
export function IconGauge({ size }) {
  return (
    <Svg size={size}>
      <path d="M4 17a8 8 0 1 1 16 0" />
      <path d="M12 17l3.5-4.5" />
      <circle cx="12" cy="17" r="1.2" />
    </Svg>
  );
}

/** 侧栏：项目账号管理（钥匙） */
export function IconKey({ size }) {
  return (
    <Svg size={size}>
      <circle cx="8" cy="8" r="3.5" />
      <path d="M10.5 10.5L19 19M16 16l1.8-1.8M18.4 18.4l1.6-1.6" />
    </Svg>
  );
}

/** 运单（快递单号） */
export function IconTruck({ size }) {
  <Svg size={size}>
    <path d="M2.5 6.5h10v9h-10z" />
    <path d="M12.5 9.5h3.5l3 3v3h-6.5z" />
    <circle cx="6" cy="17" r="1.6" />
    <circle cx="15.5" cy="17" r="1.6" />
  </Svg>
}

/** 收藏：描边星标（未收藏） */
export function IconStar({ size }) {
  return (
    <Svg size={size}>
      <path d="M12 4.5l2.35 4.76 5.15.75-3.75 3.66.89 5.33L12 16.5l-4.64 2.5.89-5.33L4.5 10l5.15-.75L12 4.5z" />
    </Svg>
  );
}

/** 收藏：实心星标（已收藏） */
export function IconStarFilled({ size }) {
  return (
    <Svg size={size}>
      <path
        d="M12 4.5l2.35 4.76 5.15.75-3.75 3.66.89 5.33L12 16.5l-4.64 2.5.89-5.33L4.5 10l5.15-.75L12 4.5z"
        fill="currentColor"
      />
    </Svg>
  );
}

/** 更多操作（三点） */
export function IconMore({ size }) {
  return (
    <Svg size={size}>
      <circle cx="6" cy="12" r="1.4" fill="currentColor" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" />
      <circle cx="18" cy="12" r="1.4" fill="currentColor" />
    </Svg>
  );
}

/** 视图切换：列表（横排条目） */
export function IconListView({ size }) {
  return (
    <Svg size={size}>
      <path d="M4 6.5h16M4 12h16M4 17.5h16" />
    </Svg>
  );
}

/** 视图切换：卡片（网格方块） */
export function IconGridView({ size }) {
  return (
    <Svg size={size}>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
    </Svg>
  );
}

/** 侧栏：报表（柱状图） */
export function IconChart({ size }) {
  return (
    <Svg size={size}>
      <path d="M4 20h16" />
      <path d="M7 20v-6M12 20V6M17 20v-9" />
    </Svg>
  );
}
