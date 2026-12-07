import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import PageHeader from '../components/PageHeader';
import ContractMetadataModal from '../components/ContractMetadataModal';
import ContractDeleteModal from '../components/ContractDeleteModal';
import { useContractScope } from '../context/ContractContext';

function formatCurrency(n) {
  return Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

/**
 * ContractsPage — 项目管理（合同列表）
 *
 * 能力：列表 + 新建 + 编辑 + 删除。
 * 弹窗与合同详情页共用（ContractMetadataModal / ContractDeleteModal）。
 * 合同列表来自 ContractContext（顶栏切换器同源），增删改后刷新。
 */
export default function ContractsPage() {
  const navigate = useNavigate();
  const { contracts, selectedId, setSelectedId, reloadContracts } = useContractScope();

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingContract, setEditingContract] = useState(null);
  const [deletingContract, setDeletingContract] = useState(null);

  const handleDeleted = async (contract) => {
    setDeletingContract(null);
    await reloadContracts();
    if (contract.id === selectedId) {
      // 删掉的正是当前项目 → 回总览，由上下文重新落到列表第一个
      navigate('/');
    }
  };

  return (
    <>
      <PageHeader
        title="项目管理"
        actions={
          <button className="btn btn-primary" onClick={() => setShowCreateModal(true)}>新建项目</button>
        }
      />
      <div className="page-content">
        {showCreateModal && (
          <ContractMetadataModal
            contract={null}
            mode="create"
            onClose={() => setShowCreateModal(false)}
            onSaved={async ({ id }) => {
              await reloadContracts();
              if (id) setSelectedId(id);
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

        {contracts.length === 0 ? (
          <div className="empty-state">
            <p>暂无项目，点击新建</p>
            <button className="btn btn-primary" onClick={() => setShowCreateModal(true)}>新建项目</button>
          </div>
        ) : (
          <div className="table-wrap">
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
                {contracts.map(c => (
                  <tr
                    key={c.id}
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
                      <span className={`tag ${c.status === '进行中' ? 'tag-green' : 'tag-gray'}`}>
                        {c.status || '进行中'}
                      </span>
                    </td>
                    <td className="cell-muted cell-nowrap">{c.created_at || '-'}</td>
                    <td>
                      <div className="row-actions" onClick={e => e.stopPropagation()}>
                        <button className="btn btn-sm" onClick={() => setEditingContract(c)}>编辑</button>
                        <button className="btn btn-sm btn-danger" onClick={() => setDeletingContract(c)}>删除</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
