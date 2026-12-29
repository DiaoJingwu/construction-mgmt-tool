import React, { useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  IconChart,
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

  const activeKey = useMemo(
    () => activeKeyOf(location.pathname, location.search),
    [location.pathname, location.search]
  );

  // 当前合同：详情页取路径 id，其余取上下文选中合同
  const routeCid = (location.pathname.match(/^\/contract\/(\d+)/) || [])[1];
  const cid = routeCid ? Number(routeCid) : (selectedId || null);

  const renderItem = (item, isSub) => {
    const Icon = item.icon;
    const isActive = activeKey === item.key;
    const disabled = !!item.contract && !cid;
    const label = (
      <>
        {Icon ? <span className="sidebar-icon icon icon-sm"><Icon /></span> : null}
        <span>{item.label}</span>
      </>
    );

    return (
      <button
        type="button"
        className={`sidebar-item${isSub ? ' sub' : ''}${isActive ? ' active' : ''}`}
        aria-current={isActive ? 'page' : undefined}
        aria-disabled={disabled ? 'true' : undefined}
        title={disabled ? '请先在顶栏选择项目' : undefined}
        onClick={() => {
          if (disabled) return;
          navigate(targetOf(item, cid));
        }}
      >
        {label}
      </button>
    );
  };

  const renderGroup = (item) => {
    const open = !!expanded[item.key];
    const Icon = item.icon;
    const groupActive = item.children.some(c => c.key === activeKey);
    return (
      <div className="sidebar-group" key={item.key}>
        <button
          type="button"
          className={`sidebar-item sidebar-group-toggle${groupActive ? ' group-active' : ''}`}
          aria-expanded={open}
          onClick={() => setExpanded(prev => ({ ...prev, [item.key]: !prev[item.key] }))}
        >
          <span className="sidebar-icon icon icon-sm"><Icon /></span>
          <span>{item.label}</span>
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
    <nav className="sidebar" aria-label="主导航">
      {NAV.map(item => (
        <React.Fragment key={item.key}>
          {item.sep ? <div className="sidebar-sep" role="separator" /> : null}
          {item.group ? renderGroup(item) : renderItem(item, false)}
        </React.Fragment>
      ))}

      {!cid ? <p className="sidebar-hint">请先在顶栏选择项目</p> : null}
    </nav>
  );
}
