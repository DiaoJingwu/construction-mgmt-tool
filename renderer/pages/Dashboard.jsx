import React, { useState, useEffect, useCallback } from 'react';
import Modal from '../components/ui/Modal';
import { ModalNotice } from '../components/InlineNotice';
import TextField from '../components/ui/TextField';
import Button from '../components/ui/Button';
import EmptyState from '../components/ui/EmptyState';
import { useSearchParams } from 'react-router-dom';
import { SHIPMENT_ALARM_THRESHOLD } from '../utils/threshold';
import { IconAlert } from '../components/Icons';
import { useContractScope } from '../context/ContractContext';

function formatCurrency(n) {
  return Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export default function Dashboard() {
  const [searchParams] = useSearchParams();
  // 当前项目来自 URL ?contractId=（顶栏切换器写入），无则取合同列表第一个
  const urlContractId = Number(searchParams.get('contractId')) || null;
  // 合同列表由页面自己读（具名读 API）；上下文只用于刷新顶栏列表 / 切换选中项目
  const scope = useContractScope();
  const { reloadContracts, setSelectedId, error: scopeError, hasSwitcher } = scope;

  const [contracts, setContracts] = useState([]);
  const [selectedId, setSelectedIdState] = useState(null);
  const [stats, setStats] = useState({ shipmentValue: 0, installValue: 0, outsourceCost: 0, totalAmount: 0 });
  const [recentActivity, setRecentActivity] = useState([]);
  const [error, setError] = useState(null);
  const [showNewModal, setShowNewModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [createError, setCreateError] = useState(null);

  // 合同行与统计数据同链加载：一次渲染出全部数字（不会出现先 0 后真值的闪烁）
  const loadData = useCallback(async () => {
    try {
      setError(null);
      const contractsData = await window.api.contract.list();
      setContracts(contractsData);

      let cid = urlContractId;
      if (!cid || !contractsData.some(c => c.id === cid)) {
        // 默认选中第一个进行中项目；一个都没有时才选第一个归档项目
        const active = contractsData.find(c => c.status !== '归档');
        cid = (active || contractsData[0])?.id ?? null;
      }
      setSelectedIdState(cid);

      if (cid) {
        const [shipment, install, outsourceActualCost, totalAll, activity] = await Promise.all([
          window.api.db.query(
            `SELECT COALESCE(SUM(si.quantity * ci.unit_price), 0) as total
             FROM shipment_items si JOIN contract_items ci ON si.item_id = ci.id
             JOIN shipments s ON si.shipment_id = s.id WHERE s.contract_id = ?`, [cid]
          ),
          window.api.db.query(
            `SELECT COALESCE(SUM(ii.quantity * ci.unit_price), 0) as total
             FROM installation_items ii JOIN contract_items ci ON ii.item_id = ci.id
             JOIN installations i ON ii.installation_id = i.id WHERE i.contract_id = ?`, [cid]
          ),
          // 外协成本：口径 = 外协总实际发生成本（外协结算上传单据的施工金额 + 采购金额）
          window.api.acceptanceUpload.actualCostTotal({ contractId: cid, sourceType: 'outsource' }),
          window.api.db.query(
            `SELECT COALESCE(SUM(total_price), 0) AS total FROM contract_items WHERE contract_id = ?`, [cid]
          ),
          window.api.db.query(
            `SELECT 'shipment' as type, record_date as date, remark as ref, created_at FROM shipments WHERE contract_id = ?
             UNION ALL SELECT 'installation' as type, record_date as date, '' as ref, created_at FROM installations WHERE contract_id = ?
             UNION ALL SELECT 'outsource' as type, order_date as date, outsourcer as ref, created_at FROM outsource_orders WHERE contract_id = ?
             ORDER BY created_at DESC LIMIT 10`, [cid, cid, cid]
          ),
        ]);

        setStats({
          shipmentValue: shipment[0]?.total || 0,
          installValue: install[0]?.total || 0,
          outsourceCost: outsourceActualCost?.total || 0,
          totalAmount: totalAll[0]?.total || 0,
        });
        setRecentActivity(activity);
      }
    } catch (e) {
      setError(e.message || '数据库连接失败');
    }
  }, [urlContractId]);

  useEffect(() => { loadData(); }, [loadData]);

  const closeNewModal = () => {
    setShowNewModal(false);
    setCreateError(null);
  };

  const handleCreateContract = async () => {
    if (!newName.trim()) {
      setCreateError('请输入项目名称');
      return;
    }
    setCreateError(null);
    try {
      const result = await window.api.contract.create({ name: newName.trim() });
      setShowNewModal(false);
      setNewName('');
      setCreateError(null);
      await reloadContracts();
      setSelectedId(result.id);
      loadData();
    } catch (e) {
      setCreateError('新增项目失败: ' + (e.message || e));
    }
  };

  const selectedContract = contracts.find(c => c.id === selectedId);

  // 发货产值 ≥ 合同金额 90% 触发告警（合同金额不含合同外项）
  const shipmentAlarm = !!(
    selectedContract?.contract_amount > 0 &&
    stats.shipmentValue / selectedContract.contract_amount >= SHIPMENT_ALARM_THRESHOLD
  );

  const displayError = error || scopeError;

  if (displayError) {
    return (
      <div className="page-content">
        <div className="card card-danger">
          <p className="card-error-text">数据库异常: {displayError}</p>
          <button className="btn btn-primary mt-8" onClick={() => { reloadContracts(); loadData(); }}>重试</button>
        </div>
      </div>
    );
  }

  // 空状态：不渲染页眉操作区（避免与空状态里的「新增项目」按钮重名）
  if (contracts.length === 0) {
    return (
      <div className="page-content">
        <EmptyState
          title="暂无项目，点击新增"
          actions={<Button variant="primary" onClick={() => setShowNewModal(true)}>新增项目</Button>}
        />
        {renderNewModal()}
      </div>
    );
  }

  return (
    <div className="page-content">
      <div className="stat-cards">
        <div className="stat-card">
          <div className="label">
            合同金额
            <span className="label-sub">(不含合同外)</span>
            {shipmentAlarm && (
              <span className="value-alarm" title={`发货产值已达合同金额的 ${Math.round((stats.shipmentValue / selectedContract.contract_amount) * 100)}%`}>
                <IconAlert size={12} />
              </span>
            )}
          </div>
          <div className={shipmentAlarm ? 'value red' : 'value blue'}>
            {formatCurrency(selectedContract?.contract_amount || 0)}
          </div>
        </div>
        <div className="stat-card">
          <div className="label">
            合同总额
            <span className="label-sub">(含合同外)</span>
          </div>
          <div className="value blue">{formatCurrency(stats.totalAmount || 0)}</div>
        </div>
        <div className="stat-card">
          <div className="label">发货产值</div>
          <div className="value green">{formatCurrency(stats.shipmentValue)}</div>
        </div>
        <div className="stat-card">
          <div className="label">安装产值</div>
          <div className="value green">{formatCurrency(stats.installValue)}</div>
        </div>
        <div className="stat-card">
          <div className="label">外协成本</div>
          <div className="value amber">{formatCurrency(stats.outsourceCost)}</div>
        </div>
      </div>

      <div className="card">
        <h3 className="card-title">进度概览</h3>
        <div className="progress-row">
          <div className="progress-label">
            发货进度: {formatCurrency(stats.shipmentValue)} / {formatCurrency(selectedContract?.contract_amount || 0)}
            {shipmentAlarm && (
              <span className="progress-alarm">
                <span className="icon icon-sm"><IconAlert /></span>
                已达 {Math.round((stats.shipmentValue / selectedContract.contract_amount) * 100)}%
              </span>
            )}
          </div>
          <div className="progress-track">
            <div className="progress-fill" style={{
              background: shipmentAlarm ? '#c62828' : '#2e7d32',
              width: `${Math.min(100, (stats.shipmentValue / (selectedContract?.contract_amount || 1)) * 100)}%`
            }} />
          </div>
        </div>
        <div className="progress-row">
          <div className="progress-label">
            安装进度: {formatCurrency(stats.installValue)} / {formatCurrency(selectedContract?.contract_amount || 0)}
          </div>
          <div className="progress-track">
            <div className="progress-fill" style={{
              background: '#e65100',
              width: `${Math.min(100, (stats.installValue / (selectedContract?.contract_amount || 1)) * 100)}%`
            }} />
          </div>
        </div>
      </div>

      {recentActivity.length > 0 && (
        <div className="card">
          <h3 className="card-title">最近动态</h3>
          <div className="activity-list">
            {recentActivity.map((a, i) => (
              <div key={i} className="activity-item">
                <span className={`tag ${a.type === 'shipment' ? 'tag-green' : a.type === 'installation' ? 'tag-orange' : 'tag-gray'}`}>
                  {a.type === 'shipment' ? '发货' : a.type === 'installation' ? '安装' : '外协'}
                </span>
                {a.ref && <span className="activity-ref">{a.ref}</span>}
                <span className="activity-date">{a.date}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {renderNewModal()}
    </div>
  );

  function renderNewModal() {
    if (!showNewModal) return null;
    return (
      <Modal title="新增项目" size="md" onClose={closeNewModal} topNotice={<ModalNotice notice={createError ? { type: 'danger', text: createError } : null} onClose={() => setCreateError(null)} />}>
        {/* Enter 直接提交：keydown 从输入框冒泡到这层容器 */}
        <div onKeyDown={e => { if (e.key === 'Enter') handleCreateContract(); }}>
          <TextField
            label="请输入项目名称"
            placeholder="项目名称"
            required
            value={newName}
            onChange={e => {
              setNewName(e.target.value);
              if (createError) setCreateError(null);
            }}
            autoFocus
          />
        </div>
        <div className="form-actions">
          <Button onClick={closeNewModal}>取消</Button>
          <Button variant="primary" onClick={handleCreateContract} disabled={!newName.trim()}>确认</Button>
        </div>
      </Modal>
    );
  }
}
