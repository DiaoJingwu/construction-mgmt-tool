import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { SHIPMENT_ALARM_THRESHOLD } from '../utils/threshold';
import { IconAlert } from '../components/Icons';
import PageHeader from '../components/PageHeader';
import { useContractScope } from '../context/ContractContext';

function formatCurrency(n) {
  return Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export default function Dashboard() {
  const navigate = useNavigate();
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

  // 合同行与统计数据同链加载：一次渲染出全部数字（不会出现先 0 后真值的闪烁）
  const loadData = useCallback(async () => {
    try {
      setError(null);
      const contractsData = await window.api.contract.list();
      setContracts(contractsData);

      let cid = urlContractId;
      if (!cid || !contractsData.some(c => c.id === cid)) cid = contractsData[0]?.id ?? null;
      setSelectedIdState(cid);

      if (cid) {
        const [shipment, install, outsource, totalAll, activity] = await Promise.all([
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
          window.api.db.query(
            `SELECT COALESCE(SUM(total_amount), 0) as total FROM outsource_orders WHERE contract_id = ?`, [cid]
          ),
          window.api.db.query(
            `SELECT COALESCE(SUM(total_price), 0) AS total FROM contract_items WHERE contract_id = ?`, [cid]
          ),
          window.api.db.query(
            `SELECT 'shipment' as type, record_date as date, doc_no as ref, created_at FROM shipments WHERE contract_id = ?
             UNION ALL SELECT 'installation' as type, record_date as date, '' as ref, created_at FROM installations WHERE contract_id = ?
             UNION ALL SELECT 'outsource' as type, order_date as date, outsourcer as ref, created_at FROM outsource_orders WHERE contract_id = ?
             ORDER BY created_at DESC LIMIT 10`, [cid, cid, cid]
          ),
        ]);

        setStats({
          shipmentValue: shipment[0]?.total || 0,
          installValue: install[0]?.total || 0,
          outsourceCost: outsource[0]?.total || 0,
          totalAmount: totalAll[0]?.total || 0,
        });
        setRecentActivity(activity);
      }
    } catch (e) {
      setError(e.message || '数据库连接失败');
    }
  }, [urlContractId]);

  useEffect(() => { loadData(); }, [loadData]);

  const handleCreateContract = async () => {
    if (!newName.trim()) return;
    try {
      const result = await window.api.contract.create({ name: newName.trim() });
      setShowNewModal(false);
      setNewName('');
      await reloadContracts();
      setSelectedId(result.id);
      loadData();
    } catch (e) {
      alert('新建项目失败: ' + (e.message || e));
    }
  };

  const handleExportReport = async () => {
    if (!selectedId) return;
    try {
      const [contractData, itemsData, shipmentsData, installsData, outsourcesData] = await Promise.all([
        window.api.db.query('SELECT * FROM contracts WHERE id = ?', [selectedId]),
        window.api.db.query('SELECT * FROM contract_items WHERE contract_id = ? ORDER BY CASE is_supplement WHEN 0 THEN 0 WHEN 2 THEN 1 WHEN 1 THEN 2 END, sort_order', [selectedId]),
        window.api.db.query(
          `SELECT s.record_date, s.doc_no, si.item_id, si.quantity, ci.name, ci.spec, ci.unit, ci.unit_price
           FROM shipments s JOIN shipment_items si ON s.id = si.shipment_id
           JOIN contract_items ci ON si.item_id = ci.id WHERE s.contract_id = ? ORDER BY s.record_date, s.id`, [selectedId]
        ),
        window.api.db.query(
          `SELECT i.record_date, ii.item_id, ii.quantity, ii.remark as position, ci.name, ci.spec, ci.unit, ci.unit_price
           FROM installations i JOIN installation_items ii ON ii.installation_id = i.id
           JOIN contract_items ci ON ii.item_id = ci.id WHERE i.contract_id = ? ORDER BY i.record_date, i.id`, [selectedId]
        ),
        window.api.db.query(
          `SELECT o.order_date, o.outsourcer, o.total_amount, oi.category, oi.name, oi.spec, oi.unit, oi.quantity, oi.unit_price
           FROM outsource_orders o JOIN outsource_items oi ON o.id = oi.order_id
           WHERE o.contract_id = ? ORDER BY o.order_date, o.id`, [selectedId]
        ),
      ]);

      const contract = contractData[0];
      if (!contract) return;

      const wbSheets = [];
      const totalItems = itemsData.length;
      const totalQty = itemsData.reduce((s, i) => s + i.quantity, 0);
      const overview = [
        ['项目名称', contract.name],
        ['合同金额', contract.contract_amount || 0],
        ['发货产值', stats.shipmentValue],
        ['安装产值', stats.installValue],
        ['外协成本', stats.outsourceCost],
        ['状态', contract.status || '进行中'],
        ['清单项数', totalItems],
        ['设备总数量', totalQty],
      ];
      const itemRows = [
        ['序号', '系统分类', '设备名称', '规格型号', '单位', '合同数量', '单价', '总价', '备注'],
        ...itemsData.map((item, idx) => [
          idx + 1,
          (item.is_supplement === 1 ? '外:' : item.is_supplement === 2 ? '补:' : '') + (item.category || ''),
          item.name, item.spec || '', item.unit || '',
          item.quantity, item.unit_price, item.total_price, item.remark || '',
        ]),
      ];

      wbSheets.push({
        name: '项目概览',
        rows: overview,
        widths: [{ wch: 12 }, { wch: 16 }],
      });

      wbSheets.push({
        name: '合同清单',
        rows: itemRows,
        widths: [{ wch: 6 }, { wch: 10 }, { wch: 18 }, { wch: 14 }, { wch: 6 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 20 }],
      });

      const shipRows = shipmentsData.length > 0
        ? [['日期', '单据号', '设备名称', '规格', '单位', '数量', '单价', '小计'],
           ...shipmentsData.map(r => [
             r.record_date, r.doc_no || '', r.name, r.spec || '', r.unit || '',
             r.quantity, r.unit_price, r.quantity * r.unit_price,
           ])]
        : [['暂无发货记录']];
      wbSheets.push({
        name: '发货记录',
        rows: shipRows,
        widths: [{ wch: 12 }, { wch: 14 }, { wch: 18 }, { wch: 12 }, { wch: 6 }, { wch: 8 }, { wch: 10 }, { wch: 12 }],
      });

      const installRows = installsData.length > 0
        ? [['日期', '设备名称', '规格', '单位', '数量', '位置', '单价', '小计'],
           ...installsData.map(r => [
             r.record_date, r.name, r.spec || '', r.unit || '',
             r.quantity, r.position || '', r.unit_price, r.quantity * r.unit_price,
           ])]
        : [['暂无安装记录']];
      wbSheets.push({
        name: '安装记录',
        rows: installRows,
        widths: [{ wch: 12 }, { wch: 18 }, { wch: 12 }, { wch: 6 }, { wch: 8 }, { wch: 14 }, { wch: 10 }, { wch: 12 }],
      });

      const outRows = outsourcesData.length > 0
        ? [['日期', '外协单位', '类别', '设备名称', '规格', '单位', '数量', '单价', '小计'],
           ...outsourcesData.map(r => [
             r.order_date, r.outsourcer, r.category || '', r.name || '', r.spec || '', r.unit || '',
             r.quantity || 0, r.unit_price || 0, (r.quantity || 0) * (r.unit_price || 0),
           ])]
        : [['暂无外协记录']];
      wbSheets.push({
        name: '外协记录',
        rows: outRows,
        widths: [{ wch: 12 }, { wch: 14 }, { wch: 10 }, { wch: 18 }, { wch: 12 }, { wch: 6 }, { wch: 8 }, { wch: 10 }, { wch: 12 }],
      });

      const savedPath = await window.api.excel.generateWorkbook({
        sheets: wbSheets,
        defaultName: `${contract.name}_项目报表.xlsx`,
      });
      if (savedPath) alert('报表已导出: ' + savedPath);
    } catch (e) {
      alert('导出失败: ' + (e.message || e));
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

  // 空状态：不渲染页眉操作区（避免与空状态里的「新建项目」按钮重名）
  if (contracts.length === 0) {
    return (
      <div className="page-content">
        <div className="empty-state">
          <p>暂无项目，点击新建</p>
          <button className="btn btn-primary" onClick={() => setShowNewModal(true)}>新建项目</button>
        </div>
        {renderNewModal()}
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title="项目总览"
        subtitle={!hasSwitcher && selectedContract ? selectedContract.name : null}
        actions={
          <>
            <button className="btn btn-primary" onClick={() => navigate(`/contract/${selectedId}`)}>查看项目详情</button>
            <button className="btn" onClick={handleExportReport}>导出项目报表</button>
            <button className="btn btn-primary" onClick={() => setShowNewModal(true)}>新建项目</button>
          </>
        }
      />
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
    </>
  );

  function renderNewModal() {
    if (!showNewModal) return null;
    return (
      <div className="modal-overlay">
        <div className="modal-content modal-md" onClick={e => e.stopPropagation()}>
          <div className="modal-header">
            <span>新建项目</span>
            <button className="modal-close" onClick={() => setShowNewModal(false)}>✕</button>
          </div>
          <div className="modal-body">
            <div className="form-group">
              <label htmlFor="new-contract-name">请输入项目名称</label>
              <input id="new-contract-name" placeholder="项目名称" value={newName} onChange={e => setNewName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleCreateContract()} autoFocus />
            </div>
            <div className="form-actions">
              <button className="btn" onClick={() => setShowNewModal(false)}>取消</button>
              <button className="btn btn-primary" onClick={handleCreateContract} disabled={!newName.trim()}>确定</button>
            </div>
          </div>
        </div>
      </div>
    );
  }
}
