import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { requestNavigate } from '../utils/navGuard';
import {
  IconChart,
  IconChevronLeft,
  IconChevronRight,
  IconFileText,
  IconFolder,
  IconGauge,
  IconKey,
  IconNote,
  IconPackage,
  IconToolbox,
  IconWrench,
} from './Icons';
import { useContractScope } from '../context/ContractContext';
import { readSidebarCollapsed, writeSidebarCollapsed } from '../utils/viewPreference';
import { FLOATING_GAP, FLOATING_VIEWPORT_PADDING } from '../hooks/useFloatingPosition';

/**
 * Sidebar — 左侧固定深色模块栏
 *
 * 菜单树（用户给定）：
 *   总览 / 合同清单 / 发货管理▾(发货记录、发货验收上传) / 安装管理▾(安装记录、安装验收上传)
 *   / 外协管理▾(外协记录、外协结算上传) / 项目账号管理 / 发货报表 / 安装报表
 *   / 基础设置▾(外协单位, 全局) / 项目管理
 *
 * 分段（sep：分隔线位置）——概览与清单 │ 业务数据 │ 工具与项目。
 * 合同详情页不再有页内 Tab 条，本栏是**唯一**的模块导航入口。
 *
 * 合同相关的菜单项需要「当前合同」：取路由路径 /contract/:id，其次取上下文选中合同；
 * 都没有时渲染为禁用态（aria-disabled），提示先在顶栏选择项目。
 *
 * 可收起（需求⑤，2026-12-29 定稿；开关位置 2026-12-30 改版）：开关固定在栏**底端**
 *   （推翻旧「开关放顶部」口径）——菜单区 .sidebar-scroll 自身滚动，底端 .sidebar-foot
 *   常驻，任何滚动位置开关都可见；底端分隔线由 .sidebar-foot 的 border-top 承担。
 *   收起为约 56px 窄图标栏——
 *   一级项只显图标（文字由 CSS 隐藏，可访问名走 aria-label / title 兜底）；二级子项
 *   （无图标）渲染为小圆点，悬停 / 键盘聚焦时浮出文字标签（`.sidebar-flyout` portal 到
 *   body + fixed，与 .marker-menu 同形态，绕开 .sidebar overflow 裁切）。收起状态记
 *   localStorage['sidebar.collapsed']（viewPreference.js 读写，非法值静默回落展开），
 *   下次启动保持；收起态分组标题点击 = 展开侧栏并展开该组。
 */
const NAV = [
  { key: 'overview', label: '总览', icon: IconGauge, to: '/' },
  { key: 'items', label: '合同清单', icon: IconFileText, contract: true, tab: 'items' },
  {
    key: 'shipment', label: '发货管理', icon: IconPackage, group: true, sep: true,
    children: [
      { key: 'shipments', label: '发货记录', contract: true, tab: 'shipments' },
      { key: 'shipment-accept', label: '发货验收上传', contract: true, tab: 'shipment-accept' },
    ],
  },
  {
    key: 'installation', label: '安装管理', icon: IconWrench, group: true,
    children: [
      { key: 'installations', label: '安装记录', contract: true, tab: 'installations' },
      { key: 'installation-accept', label: '安装验收上传', contract: true, tab: 'installation-accept' },
    ],
  },
  {
    key: 'outsource', label: '外协管理', icon: IconToolbox, group: true,
    children: [
      { key: 'outsource', label: '外协记录', contract: true, tab: 'outsource' },
      { key: 'outsource-accept', label: '外协结算上传', contract: true, tab: 'outsource-accept' },
    ],
  },
  { key: 'credentials', label: '项目账号管理', icon: IconKey, contract: true, tab: 'credentials', sep: true },
  { key: 'project-files', label: '项目文件管理', icon: IconFileText, contract: true, tab: 'project-files' },
  { key: 'shipment-report', label: '发货报表', icon: IconChart, contract: true, tab: 'shipment-report' },
  { key: 'install-report', label: '安装报表', icon: IconChart, contract: true, tab: 'install-report' },
  // v17 基础设置（全局域，不挂合同）：本期只放外协单位库
  {
    key: 'settings', label: '基础设置', icon: IconNote, group: true, sep: true,
    children: [
      { key: 'settings-units', label: '外协单位', to: '/settings/outsource-units' },
    ],
  },
  { key: 'contracts', label: '项目管理', icon: IconFolder, to: '/contracts' },
];

/** 合同详情页的模块 key（与 ?tab= 取值一致） */
const MODULE_KEYS = [
  'items', 'shipments', 'installations', 'outsource', 'credentials', 'project-files', 'shipment-report', 'install-report',
  'shipment-accept', 'installation-accept', 'outsource-accept',
];

/** 由当前路由推导出应高亮的菜单项 */
function activeKeyOf(pathname, search) {
  if (pathname === '/') return 'overview';
  if (pathname === '/contracts') return 'contracts';
  if (pathname === '/settings/outsource-units') return 'settings-units';
  const params = new URLSearchParams(search);
  const tab = params.get('tab') || 'items';
  if (tab === 'shipments') return 'shipments';
  if (tab === 'installations') return 'installations';
  if (tab === 'outsource') return 'outsource';
  if (tab === 'shipment-accept') return 'shipment-accept';
  if (tab === 'installation-accept') return 'installation-accept';
  if (tab === 'outsource-accept') return 'outsource-accept';
  // 非法 tab 回落「合同清单」（与 ContractDetail 的模块回落保持一致）
  return MODULE_KEYS.includes(tab) ? tab : 'items';
}

/** 菜单项的目标地址 */
function targetOf(item, cid) {
  if (item.to) return item.to;
  const params = new URLSearchParams();
  if (item.tab) params.set('tab', item.tab);
  if (item.filter) params.set('filter', item.filter);
  return `/contract/${cid}?${params.toString()}`;
}

export default function Sidebar() {
  const location = useLocation();
  const navigate = useNavigate();
  const { selectedId } = useContractScope();
  const [expanded, setExpanded] = useState({ shipment: true, installation: true, outsource: true });
  // 收起态：初值从 localStorage 读（无 / 非法 → 默认展开），下次启动保持
  const [collapsed, setCollapsed] = useState(() => readSidebarCollapsed());
  // 收起态二级子项的文字标签浮层：{ label, x, y }（视口坐标，fixed 定位）
  const [flyout, setFlyout] = useState(null);

  const activeKey = useMemo(
    () => activeKeyOf(location.pathname, location.search),
    [location.pathname, location.search]
  );

  // 当前合同：详情页取路径 id，其余取上下文选中合同
  const routeCid = (location.pathname.match(/^\/contract\/(\d+)/) || [])[1];
  const cid = routeCid ? Number(routeCid) : (selectedId || null);

  /** 应用收起态并落 localStorage（写失败在 viewPreference 内部静默忽略） */
  const applyCollapsed = (next) => {
    setCollapsed(next);
    writeSidebarCollapsed(next);
    if (!next) setFlyout(null);
  };

  /** 收起态二级子项悬停 / 聚焦：在圆点右侧浮出文字标签（不依赖图标） */
  const showFlyout = (item) => (event) => {
    if (!collapsed) return;
    const r = event.currentTarget.getBoundingClientRect();
    const vh = typeof window !== 'undefined' ? window.innerHeight : 0;
    const y = Math.min(
      Math.max(r.top + r.height / 2, FLOATING_VIEWPORT_PADDING),
      Math.max(FLOATING_VIEWPORT_PADDING, vh - FLOATING_VIEWPORT_PADDING)
    );
    setFlyout({ label: item.label, x: r.right + FLOATING_GAP, y });
  };
  const hideFlyout = () => setFlyout(null);

  const renderItem = (item, isSub) => {
    const Icon = item.icon;
    const isActive = activeKey === item.key;
    const disabled = !!item.contract && !cid;
    const flyoutProps = collapsed && isSub
      ? {
          onMouseEnter: showFlyout(item),
          onMouseLeave: hideFlyout,
          onFocus: showFlyout(item),
          onBlur: hideFlyout,
        }
      : null;

    return (
      <button
        type="button"
        key={item.key}
        className={`sidebar-item${isSub ? ' sub' : ''}${isActive ? ' active' : ''}`}
        aria-current={isActive ? 'page' : undefined}
        aria-disabled={disabled ? 'true' : undefined}
        aria-label={collapsed ? item.label : undefined}
        title={disabled ? '请先在顶栏选择项目' : collapsed && !isSub ? item.label : undefined}
        onClick={() => {
          if (disabled) return;
          // 口径②：dirty 整页表单侧栏切走被路由守卫拦下（弹同款「尚未保存」确认）
          requestNavigate(() => navigate(targetOf(item, cid)));
        }}
        {...flyoutProps}
      >
        {Icon ? <span className="sidebar-icon icon icon-sm"><Icon /></span> : null}
        {isSub ? <span className="sidebar-sub-dot" aria-hidden="true" /> : null}
        <span className="sidebar-label">{item.label}</span>
      </button>
    );
  };

  const renderGroup = (item) => {
    const Icon = item.icon;
    const groupActive = item.children.some(c => c.key === activeKey);

    if (collapsed) {
      // 收起态：分组标题只显图标；二级子项恒渲染（忽略分组折叠态），悬停浮出文字；
      // 点击标题 = 展开侧栏并展开该组
      return (
        <div className="sidebar-group" key={item.key}>
          <button
            type="button"
            className={`sidebar-item sidebar-group-toggle${groupActive ? ' group-active' : ''}`}
            aria-expanded
            aria-label={item.label}
            title={item.label}
            onClick={() => {
              setExpanded(prev => ({ ...prev, [item.key]: true }));
              applyCollapsed(false);
            }}
          >
            <span className="sidebar-icon icon icon-sm"><Icon /></span>
            <span className="sidebar-label">{item.label}</span>
            <span className="icon icon-sm sidebar-chevron">
              <IconChevronRight />
            </span>
          </button>
          <div className="sidebar-subgroup">
            {item.children.map(child => renderItem(child, true))}
          </div>
        </div>
      );
    }

    const open = !!expanded[item.key];
    return (
      <div className="sidebar-group" key={item.key}>
        <button
          type="button"
          className={`sidebar-item sidebar-group-toggle${groupActive ? ' group-active' : ''}`}
          aria-expanded={open}
          onClick={() => setExpanded(prev => ({ ...prev, [item.key]: !prev[item.key] }))}
        >
          <span className="sidebar-icon icon icon-sm"><Icon /></span>
          <span className="sidebar-label">{item.label}</span>
          <span className={`icon icon-sm sidebar-chevron${open ? ' expanded' : ''}`}>
            <IconChevronRight />
          </span>
        </button>
        {open ? (
          <div className="sidebar-subgroup">
            {item.children.map(child => renderItem(child, true))}
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <>
      <nav className={`sidebar${collapsed ? ' collapsed' : ''}`} aria-label="主导航">
        <div className="sidebar-scroll">
          {NAV.map(item => (
            <React.Fragment key={item.key}>
              {item.sep ? <div className="sidebar-sep" role="separator" /> : null}
              {item.group ? renderGroup(item) : renderItem(item, false)}
            </React.Fragment>
          ))}

          {!cid ? <p className="sidebar-hint">请先在顶栏选择项目</p> : null}
        </div>
        <div className="sidebar-foot">
          <button
            type="button"
            className="sidebar-item sidebar-collapse-toggle"
            aria-label={collapsed ? '展开侧栏' : '收起侧栏'}
            aria-expanded={!collapsed}
            title={collapsed ? '展开侧栏' : '收起侧栏'}
            onClick={() => applyCollapsed(!collapsed)}
          >
            <span className="sidebar-icon icon icon-sm">
              {collapsed ? <IconChevronRight /> : <IconChevronLeft />}
            </span>
            <span className="sidebar-label">收起侧栏</span>
          </button>
        </div>
      </nav>
      {collapsed && flyout
        ? createPortal(
            <span
              className="sidebar-flyout"
              style={{ left: flyout.x, top: flyout.y }}
              aria-hidden="true"
            >
              {flyout.label}
            </span>,
            document.body
          )
        : null}
    </>
  );
}
