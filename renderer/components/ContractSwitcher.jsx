import React from 'react';
import { useContractScope } from '../context/ContractContext';
import { requestNavigate } from '../utils/navGuard';

/**
 * ContractSwitcher — 顶栏的全局项目切换器
 *
 * - 原生 <select>：键盘可达、读屏可用。
 * - 合同列表为空时**不渲染 select**（渲染文本占位）——空库时全应用不应出现 combobox。
 * - **只列进行中的项目**：已归档项目选不到。
 *   若当前正在查看某个归档项目，用一行灰色「XXX（已归档）」的 disabled option 承接，
 *   这样看得到在翻哪个项目，又不会被误选中。
 * - 切换后写入 URL（?contractId=；若当前在合同详情页则连路径 id 一起换），
 *   详见 ContractContext#selectContract。
 */
export default function ContractSwitcher() {
  const { activeContracts, archivedContracts, selectedId, setSelectedId, loading, error } = useContractScope();

  // 当前选中的是归档项目 → 灰色不可选项
  const selectedArchived = archivedContracts.find(c => c.id === selectedId);

  // 顶栏空间有限（select max-width 280px，长项目名会被截断），
  // 用 title 兜底：鼠标悬停能看到完整项目名与归档标记。
  const selectedActive = activeContracts.find(c => c.id === selectedId);
  const selectedLabel = selectedArchived
    ? `${selectedArchived.name}（已归档）`
    : (selectedActive ? selectedActive.name : '');

  if (activeContracts.length === 0 && !selectedArchived) {
    // 一个项目都没有 → 「暂无项目」；有项目但全部已归档 → 「暂无进行中项目」
    const hasOnlyArchived = archivedContracts.length > 0;
    return (
      <span className="switcher-empty">
        {error
          ? '项目加载失败'
          : (loading ? '加载中…' : (hasOnlyArchived ? '暂无进行中项目' : '暂无项目'))}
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
        title={selectedLabel}
        onChange={e => { const next = e.target.value; requestNavigate(() => setSelectedId(next)); }}
      >
        {selectedArchived && (
          <option value={selectedArchived.id} disabled>
            {selectedArchived.name}（已归档）
          </option>
        )}
        {activeContracts.map(c => (
          <option key={c.id} value={c.id}>{c.name}</option>
        ))}
      </select>
    </div>
  );
}
