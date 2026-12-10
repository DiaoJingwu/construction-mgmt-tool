import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import ContractMetadataModal from '../components/ContractMetadataModal';
import ContractDeleteModal from '../components/ContractDeleteModal';
import ContractStatusModal from '../components/ContractStatusModal';
import { useContractScope, ARCHIVED_STATUS } from '../context/ContractContext';
import Button from '../components/ui/Button';
import Badge from '../components/ui/Badge';
import EmptyState from '../components/ui/EmptyState';

/** 新建项目后目标行的高亮时长（毫秒）。 */
const FLASH_DURATION = 1800;

/** 尊重系统「减动效」设置：开启时不做平滑滚动。 */
function scrollBehavior() {
  try {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return 'auto';
    }
  } catch (e) {
    // jsdom / 老环境没有 matchMedia —— 退回即时滚动
  }
  return 'smooth';
}

function formatCurrency(n) {
  return Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

/** 状态筛选（全部 / 进行中 / 归档）。 */
const STATUS_FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'active', label: '进行中' },
  { key: 'archived', label: '归档' },
];

/**
 * ContractsPage — 项目管理（合同列表）
 *
 * 能力：列表 + 新建 + 编辑 + 删除 + 状态变更（归档 / 恢复）。
 * 弹窗与合同详情页共用（ContractMetadataModal / ContractDeleteModal / ContractStatusModal）。
 * 合同列表来自 ContractContext（顶栏切换器同源），增删改后刷新。
 *
 * 归档口径：**仅** '归档' 视为已归档（与主进程 contractGuard 一致）。
 * 归档行整行置灰，且只剩「恢复」一个操作（编辑 / 删除禁用）。
 */
export default function ContractsPage() {
  const navigate = useNavigate();
  const { contracts, selectedId, setSelectedId, reloadContracts } = useContractScope();

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingContract, setEditingContract] = useState(null);
  const [deletingContract, setDeletingContract] = useState(null);
  const [statusTarget, setStatusTarget] = useState(null);
  const [statusFilter, setStatusFilter] = useState('all');

  // 项目列表容器 + 保存后要定位高亮的项目 id
  const contractsTableRef = useRef(null);
  const [flashContractId, setFlashContractId] = useState(null);

  // 新建项目后把新行滚动进视野并短暂高亮 —— 不用再手动滑下去找
  useEffect(() => {
    if (!flashContractId) return;
    const root = contractsTableRef.current;
    const el = root ? root.querySelector(`tr[data-contract-id="${flashContractId}"]`) : null;
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: scrollBehavior() });
    }
    const timer = setTimeout(() => setFlashContractId(null), FLASH_DURATION);
    return () => clearTimeout(timer);
  }, [contracts, flashContractId]);

  const handleDeleted = async (contract) => {
    setDeletingContract(null);
    await reloadContracts();
    if (contract.id === selectedId) {
      // 删掉的正是当前项目 → 回总览，由上下文重新落到列表第一个
      navigate('/');
    }
  };

  const handleStatusChanged = async () => {
    setStatusTarget(null);
    await reloadContracts();
  };

  const filtered = contracts.filter(c => {
    if (statusFilter === 'active') return c.status !== ARCHIVED_STATUS;
    if (statusFilter === 'archived') return c.status === ARCHIVED_STATUS;
    return true;
  });

  return (
    <div className="page-content">
      {showCreateModal && (
        <ContractMetadataModal
          contract={null}
          mode="create"
          onClose={() => setShowCreateModal(false)}
          onSaved={async ({ id }) => {
            await reloadContracts();
            if (id) {
              setSelectedId(id);
              setFlashContractId(id);
            }
          }}
        />
      )}
      {editingContract && (
        <ContractMetadataModal
          contract={editingContract}
          mode="edit"
          onClose={() => setEditingContract(null)}
          onSaved={async () => { await reloadContracts(); }}
        />
      )}
      {deletingContract && (
        <ContractDeleteModal
          contract={deletingContract}
          onClose={() => setDeletingContract(null)}
          onDeleted={handleDeleted}
        />
      )}
      {statusTarget && (
        <ContractStatusModal
          contract={statusTarget.contract}
          mode={statusTarget.mode}
          onClose={() => setStatusTarget(null)}
          onDone={handleStatusChanged}
        />
      )}

      {contracts.length > 0 && (
        <div className="toolbar toolbar-sticky">
          <div className="toolbar-left">
            <Button variant="primary" onClick={() => setShowCreateModal(true)}>新建项目</Button>
          </div>
          <div className="toolbar-right">
            <div className="segmented" role="group" aria-label="状态筛选">
              {STATUS_FILTERS.map(f => (
                <button
                  key={f.key}
                  type="button"
                  className={`segmented-item${statusFilter === f.key ? ' active' : ''}`}
                  aria-pressed={statusFilter === f.key}
                  onClick={() => setStatusFilter(f.key)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {contracts.length === 0 ? (
        <EmptyState
          title="暂无项目，点击新建"
          actions={<Button variant="primary" onClick={() => setShowCreateModal(true)}>新建项目</Button>}
        />
      ) : (
        <div className="table-wrap table-wrap-scroll" ref={contractsTableRef}>
          <table className="detail-table">
            <thead>
              <tr>
                <th>项目名称</th>
                <th>合同编号</th>
                <th>甲方单位</th>
                <th className="col-right">合同金额</th>
                <th>状态</th>
                <th>创建时间</th>
                <th className="col-actions">操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(c => {
                const isArchived = c.status === ARCHIVED_STATUS;
                return (
                <tr
                  key={c.id}
                  data-contract-id={c.id}
                  className={[
                    isArchived ? 'row-archived' : '',
                    flashContractId === c.id ? 'row-flash' : '',
                  ].filter(Boolean).join(' ') || undefined}
                  style={{ cursor: 'pointer' }}
                  tabIndex={0}
                  onClick={() => navigate(`/contract/${c.id}`)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      navigate(`/contract/${c.id}`);
                    }
                  }}
                >
                  <td className="cell-strong">{c.name}</td>
                  <td className="cell-muted">{c.contract_no || '-'}</td>
                  <td className="cell-muted">{c.client_name || '-'}</td>
                  <td className="col-right num">{formatCurrency(c.contract_amount)}</td>
                  <td>
                    <Badge variant={isArchived ? 'gray' : 'green'}>
                      {c.status || '进行中'}
                    </Badge>
                  </td>
                  <td className="cell-muted cell-nowrap">{c.created_at || '-'}</td>
                  <td>
                    <div className="row-actions" onClick={e => e.stopPropagation()}>
                      {isArchived ? (
                        <Button size="sm" onClick={() => setStatusTarget({ contract: c, mode: 'restore' })}>恢复</Button>
                      ) : (
                        <>
                          <Button size="sm" onClick={() => setEditingContract(c)}>编辑</Button>
                          <Button size="sm" onClick={() => setStatusTarget({ contract: c, mode: 'archive' })}>归档</Button>
                          <Button size="sm" variant="danger" onClick={() => setDeletingContract(c)}>删除</Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
