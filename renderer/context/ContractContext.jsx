import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';

/**
 * ContractContext — 合同上下文（合同列表 + 当前选中合同）
 *
 * 职责：
 *  - 全应用**只有这一处**加载合同列表（走主进程具名读 contract:list，见 services/contracts.js#list）。
 *    渲染层不再自己写 SELECT（CLAUDE.md R1：新增查询走主进程具名业务函数）。
 *  - 持有「当前选中合同」，并与 URL 参数 `?contractId=` 双向同步（URL 是可分享的持久化形态）。
 *
 * 缺省（无 Provider）时 useContractScope() 会退化为自持模式 —— 组件单独渲染时
 * （既有单测大量直接渲染 <Dashboard/>）仍能拿到合同列表与选中项，行为与改造前一致。
 */

const ContractContext = createContext(null);

/** 从路由路径解析当前合同 id：/contract/:id → id */
function parseRouteContractId(pathname) {
  const m = String(pathname || '').match(/^\/contract\/(\d+)/);
  return m ? Number(m[1]) : null;
}

/**
 * 合同上下文的实际实现。
 * @param {boolean} enabled 是否真正生效（无 Provider 的独立渲染场景为 false）
 */
function useContractScopeCore(enabled) {
  const [contracts, setContracts] = useState([]);
  const [selectedId, setSelectedIdState] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();

  const reloadContracts = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    try {
      const rows = await window.api.contract.list();
      setContracts(Array.isArray(rows) ? rows : []);
      setError(null);
    } catch (e) {
      setError(e.message || '合同列表加载失败');
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => { reloadContracts(); }, [reloadContracts]);

  // URL → 选中状态：详情页路径 id 优先，其次查询参数 ?contractId=
  const routeContractId = parseRouteContractId(location.pathname);
  const queryContractId = Number(searchParams.get('contractId')) || null;
  useEffect(() => {
    const next = routeContractId || queryContractId;
    if (!next) return;
    setSelectedIdState(prev => (prev === next ? prev : next));
  }, [routeContractId, queryContractId]);

  // 列表就绪后，当前选中无效 → 落到列表第一个
  useEffect(() => {
    if (!enabled || contracts.length === 0) return;
    setSelectedIdState(prev => {
      if (prev !== null && contracts.some(c => c.id === prev)) return prev;
      return contracts[0].id;
    });
  }, [contracts, enabled]);

  // 显式切换当前合同（顶栏切换器 / 新建成功后）
  const selectContract = useCallback((id) => {
    const next = Number(id);
    if (!next) return;
    setSelectedIdState(next);
    const params = new URLSearchParams(searchParams);
    if (routeContractId) {
      // 详情页：换路径 id，保留 tab / filter 等其它参数
      params.delete('contractId');
      navigate(`/contract/${next}?${params.toString()}`, { replace: true });
    } else {
      params.set('contractId', String(next));
      setSearchParams(params, { replace: true });
    }
  }, [searchParams, setSearchParams, navigate, routeContractId]);

  return useMemo(() => ({
    contracts,
    selectedId,
    setSelectedId: selectContract,
    reloadContracts,
    loading,
    error,
    // 顶栏是否已提供项目切换器（Provider 由 AppShell 渲染时为 true）
    hasSwitcher: false,
  }), [contracts, selectedId, selectContract, reloadContracts, loading, error]);
}

/** 提供合同上下文（应用外壳用） */
export function ContractProvider({ children }) {
  const value = useContractScopeCore(true);
  const withSwitcher = useMemo(() => ({ ...value, hasSwitcher: true }), [value]);
  return <ContractContext.Provider value={withSwitcher}>{children}</ContractContext.Provider>;
}

/**
 * 读取合同上下文。
 * 有 Provider → 用共享状态；无 Provider（组件单独渲染）→ 被动模式：
 * 只提供「切换选中合同」（写 URL）能力，不加载合同列表（由页面自己读）。
 */
export function useContractScope() {
  const ctx = useContext(ContractContext);
  const standalone = useContractScopeCore(false);
  return ctx ?? standalone;
}

export default ContractContext;
