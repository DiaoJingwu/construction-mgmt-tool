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

/**
 * 归档状态字面量。
 * 判定规则与主进程 contractGuard 一致：**仅** '归档' 视为已归档，
 * 其余取值（含历史遗留 '已完成'）一律视为进行中。
 */
export const ARCHIVED_STATUS = '归档';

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
  // 归档项目优先让位：默认落到**第一个进行中**项目；一个进行中的都没有时
  // 才落到第一个归档项目（保证只有归档项目时应用仍可用）。
  useEffect(() => {
    if (!enabled || contracts.length === 0) return;
    setSelectedIdState(prev => {
      if (prev !== null && contracts.some(c => c.id === prev)) return prev;
      const active = contracts.find(c => c.status !== ARCHIVED_STATUS);
      return (active || contracts[0]).id;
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

  // 进行中 / 已归档拆分：
  //  - activeContracts：顶栏切换器与「默认选中」只用进行中的项目
  //  - archivedContracts：当前选中的项目若已归档，由切换器用灰色项承接
  //  - contracts：全部项目（项目管理页要用）
  const activeContracts = useMemo(
    () => contracts.filter(c => c.status !== ARCHIVED_STATUS),
    [contracts]
  );
  const archivedContracts = useMemo(
    () => contracts.filter(c => c.status === ARCHIVED_STATUS),
    [contracts]
  );

  return useMemo(() => ({
    contracts,
    activeContracts,
    archivedContracts,
    selectedId,
    setSelectedId: selectContract,
    reloadContracts,
    loading,
    error,
    // 顶栏是否已提供项目切换器（Provider 由 AppShell 渲染时为 true）
    hasSwitcher: false,
  }), [contracts, activeContracts, archivedContracts, selectedId, selectContract, reloadContracts, loading, error]);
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
