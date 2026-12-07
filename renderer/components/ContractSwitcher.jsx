import React from 'react';
import { useContractScope } from '../context/ContractContext';

/**
 * ContractSwitcher — 顶栏的全局项目切换器
 *
 * - 原生 <select>：键盘可达、读屏可用。
 * - 合同列表为空时**不渲染 select**（渲染文本占位）——空库时全应用不应出现 combobox。
 * - 切换后写入 URL（?contractId=；若当前在合同详情页则连路径 id 一起换），
 *   详见 ContractContext#selectContract。
 */
export default function ContractSwitcher() {
  const { contracts, selectedId, setSelectedId, loading, error } = useContractScope();

  if (contracts.length === 0) {
    return (
      <span className="switcher-empty">
        {error ? '项目加载失败' : (loading ? '加载中…' : '暂无项目')}
      </span>
    );
  }

  return (
    <div className="switcher">
      <label className="switcher-label" htmlFor="contract-switcher">项目名称</label>
      <select
        id="contract-switcher"
        className="switcher-select"
        value={selectedId || ''}
        onChange={e => setSelectedId(e.target.value)}
      >
        {contracts.map(c => (
          <option key={c.id} value={c.id}>{c.name}</option>
        ))}
      </select>
    </div>
  );
}
