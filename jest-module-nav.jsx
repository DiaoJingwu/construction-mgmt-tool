/**
 * jest-module-nav.jsx — 合同详情页的模块切换替身（测试专用，不参与打包）
 *
 * 背景：合同详情页的页内 Tab 条已移除（导航入口唯一 = 左侧导航栏），
 * 模块切换改由 URL `?tab=xxx` 寻址。本组件在测试里模拟左侧导航栏的切换动作：
 *   点击 → navigate(/contract/<id>?tab=xxx)
 * 与真实侧栏行为一致（同一路由实例、不重挂载），因此场景测试里原有的
 * `fireEvent.click(screen.getByText('发货记录'))` 断言可以继续使用。
 */
import React from 'react';
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import RecordFormPage from './renderer/pages/forms/RecordFormPage';

export const TAB_MODULES = [
  { key: 'items', label: '合同清单' },
  { key: 'shipments', label: '发货记录' },
  { key: 'installations', label: '安装记录' },
  { key: 'outsource', label: '外协记录' },
  { key: 'credentials', label: '账号密码' },
  { key: 'project-files', label: '项目文件管理' },
  { key: 'shipment-report', label: '发货报表' },
  { key: 'install-report', label: '安装报表' },
  { key: 'shipment-accept', label: '发货验收上传' },
  { key: 'installation-accept', label: '安装验收上传' },
  { key: 'outsource-accept', label: '外协结算上传' },
];

export default function ModuleNav() {
  const location = useLocation();
  const navigate = useNavigate();
  const cid = (location.pathname.match(/\/contract\/(\d+)/) || [])[1] || '1';
  const tab = new URLSearchParams(location.search).get('tab') || 'items';
  // 非法 tab 回落「合同清单」（与 ContractDetail / 侧栏一致）
  const current = TAB_MODULES.some(m => m.key === tab) ? tab : 'items';
  return (
    <>
    <nav data-testid="module-nav">
      {TAB_MODULES.map(m => (
        <button
          key={m.key}
          type="button"
          className={`module-nav-item${current === m.key ? ' active' : ''}`}
          aria-current={current === m.key ? 'page' : undefined}
          onClick={() => navigate(`/contract/${cid}?tab=${m.key}`)}
        >
          {m.label}
        </button>
      ))}
    </nav>
    {/* 需求③：场景测试的 Routes 只挂了 /contract/:id；表单路由兜底挂在这里，
        「新增/编辑 → 整页表单 → 保存返回」全链路无需逐场景补 Route。
        列表路由在测试自己的 <Routes> 里匹配，这里只声明 form 路由，不会双渲染。 */}
    <Routes>
      <Route path="/contract/:id/form/:kind" element={<RecordFormPage />} />
    </Routes>
    </>
  );
}
