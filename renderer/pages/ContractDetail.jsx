import React, { useState, useEffect, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { MARKER, getItemMarkerInfo } from '../utils/marker';
import ShipmentsTab from '../components/ShipmentsTab';
import InstallationsTab from '../components/InstallationsTab';
import OutsourceTab from '../components/OutsourceTab';
import ShipmentReport from '../components/ShipmentReport';
import InstallReport from '../components/InstallReport';
import CredentialsTab from '../components/CredentialsTab';

const TABS = [
  { key: 'items', label: '合同清单' },
  { key: 'shipments', label: '发货记录' },
  { key: 'installations', label: '安装记录' },
  { key: 'outsource', label: '外协记录' },
  { key: 'credentials', label: '账号密码' },
  { key: 'shipment-report', label: '发货报表' },
  { key: 'install-report', label: '安装报表' },
];

function formatCurrency(n) {
  return Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export default function ContractDetail() {
  const { id } = useParams();
  const contractId = Number(id);
  const [contract, setContract] = useState(null);
  const [items, setItems] = useState([]);
  const [shippedMap, setShippedMap] = useState({});
  const [installedMap, setInstalledMap] = useState({});
  const [activeTab, setActiveTab] = useState('items');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showItemModal, setShowItemModal] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [showContractEditModal, setShowContractEditModal] = useState(false);
  const [contractEditForm, setContractEditForm] = useState({});
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
  const [showBatchMarkerModal, setShowBatchMarkerModal] = useState(false);
  const [batchMarkerSelected, setBatchMarkerSelected] = useState({});
  const [batchDeleteSelected, setBatchDeleteSelected] = useState({});
  const [showBatchDeleteModal, setShowBatchDeleteModal] = useState(false);

  // Item form state
  const [itemForm, setItemForm] = useState({
    category: '', name: '', spec: '', unit: '', quantity: 0,
    unit_price: 0, total_price: 0, remark: '', is_supplement: 0,
  });

  const loadData = useCallback(async () => {
    try {
      setError(null);
      setLoading(true);

      const contractData = await window.api.db.query('SELECT * FROM contracts WHERE id = ?', [contractId]);
      if (contractData.length === 0) {
        setError('合同不存在');
        setLoading(false);
        return;
      }
      setContract(contractData[0]);

      const itemsData = await window.api.db.query(
        'SELECT * FROM contract_items WHERE contract_id = ? ORDER BY CASE is_supplement WHEN 0 THEN 0 WHEN 2 THEN 1 WHEN 1 THEN 2 END, sort_order, id',
        [contractId]
      );
      setItems(itemsData);

      // Load shipped quantities
      const shipped = await window.api.db.query(
        `SELECT si.item_id, SUM(si.quantity) as total
         FROM shipment_items si JOIN shipments s ON si.shipment_id = s.id
         WHERE s.contract_id = ? GROUP BY si.item_id`, [contractId]
      );
      const sMap = {};
      shipped.forEach(r => { sMap[r.item_id] = r.total; });
      setShippedMap(sMap);

      // Load installed quantities
      const installed = await window.api.db.query(
        `SELECT ii.item_id, SUM(ii.quantity) as total
         FROM installation_items ii JOIN installations i ON ii.installation_id = i.id
         WHERE i.contract_id = ? GROUP BY ii.item_id`, [contractId]
      );
      const iMap = {};
      installed.forEach(r => { iMap[r.item_id] = r.total; });
      setInstalledMap(iMap);

      setLoading(false);
    } catch (e) {
      setError(e.message);
      setLoading(false);
    }
  }, [contractId]);

  useEffect(() => { loadData(); }, [loadData]);

  const recalcContractAmount = async () => {
    const result = await window.api.db.query(
      'SELECT SUM(total_price) as total FROM contract_items WHERE contract_id = ?',
      [contractId]
    );
    const total = result[0]?.total || 0;
    await window.api.db.run('UPDATE contracts SET contract_amount = ? WHERE id = ?', [total, contractId]);
  };

  const handleSaveItem = async () => {
    const f = itemForm;
    // Bug B 修复：负数输入校验（防御层 3 — 保存时拦截）
    if (!Number.isFinite(f.quantity) || f.quantity < 0) {
      alert('数量不能为负数');
      return;
    }
    if (!Number.isFinite(f.unit_price) || f.unit_price < 0) {
      alert('单价不能为负数');
      return;
    }
    const total_price = f.quantity * f.unit_price;

    if (editingItem) {
      const oldMarker = editingItem.is_supplement;
      const newMarker = f.is_supplement;

      await window.api.db.run(
        `UPDATE contract_items SET category=?, name=?, spec=?, unit=?, quantity=?, unit_price=?, total_price=?, remark=?, is_supplement=?
         WHERE id=?`,
        [f.category, f.name, f.spec, f.unit, f.quantity, f.unit_price, total_price, f.remark, newMarker, editingItem.id]
      );

      // 外转补：sort_order 排在现有增补项后面
      if (oldMarker === MARKER.OUTSIDE_CONTRACT && newMarker === MARKER.SUPPLEMENT) {
        const existingSupplements = items.filter(i => i.is_supplement === MARKER.SUPPLEMENT);
        const nextSortOrder = existingSupplements.length > 0
          ? Math.max(...existingSupplements.map(i => i.sort_order || 0)) + 1
          : 1;
        await window.api.db.run(
          `UPDATE contract_items SET sort_order = ? WHERE id = ?`,
          [nextSortOrder, editingItem.id]
        );
      }
    } else {
      // 按 is_supplement 分组计算 sort_order，增补项排在普通项之后
      const sameGroup = items.filter(it => it.is_supplement === f.is_supplement);
      const maxOrder = sameGroup.length > 0 ? Math.max(...sameGroup.map(it => it.sort_order || 0)) : 0;
      const newSortOrder = maxOrder + 1;
      await window.api.db.run(
        `INSERT INTO contract_items (contract_id, sort_order, category, name, spec, unit, quantity, unit_price, total_price, is_supplement, remark)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [contractId, newSortOrder, f.category, f.name, f.spec, f.unit, f.quantity, f.unit_price, total_price, f.is_supplement, f.remark]
      );
    }

    await recalcContractAmount();
    setShowItemModal(false);
    setEditingItem(null);
    resetItemForm();
    loadData();
  };

  const handleEditItem = (item) => {
    setEditingItem(item);
    setItemForm({
      category: item.category || '',
      name: item.name,
      spec: item.spec || '',
      unit: item.unit || '',
      quantity: item.quantity,
      unit_price: item.unit_price,
      total_price: item.total_price,
      remark: item.remark || '',
      is_supplement: item.is_supplement,
    });
    setShowItemModal(true);
  };

  const handleDeleteItem = async (item) => {
    if (shippedMap[item.id]) {
      alert('该设备已有发货记录，不能删除');
      return;
    }
    if (!window.confirm(`确定删除「${item.name}」？`)) return;
    const deletedSortOrder = item.sort_order;
    await window.api.db.run('DELETE FROM contract_items WHERE id = ?', [item.id]);
    // Bug A 修复：删除后重排 sort_order，仅在同一个 is_supplement 分组内递减
    await window.api.db.run(
      'UPDATE contract_items SET sort_order = sort_order - 1 WHERE contract_id = ? AND is_supplement = ? AND sort_order > ?',
      [contractId, item.is_supplement, deletedSortOrder]
    );
    await recalcContractAmount();
    loadData();
  };

  const handleBatchDeleteItems = useCallback(async () => {
    const deletableIds = Object.keys(batchDeleteSelected)
      .filter(id => batchDeleteSelected[id] && !shippedMap[parseInt(id)])
      .map(id => parseInt(id));

    if (deletableIds.length === 0) {
      alert('所选设备均已有发货记录，无法删除');
      return;
    }

    const skippedCount = Object.keys(batchDeleteSelected).filter(id => batchDeleteSelected[id] && shippedMap[parseInt(id)]).length;

    const placeholders = deletableIds.map(() => '?').join(',');

    await window.api.db.run(
      `DELETE FROM contract_items WHERE id IN (${placeholders})`,
      deletableIds
    );

    // 对每个 is_supplement 组重新分配 sort_order，消除空洞
    for (const group of [0, 1, 2]) {
      const remaining = await window.api.db.query(
        `SELECT id FROM contract_items WHERE contract_id = ? AND is_supplement = ? ORDER BY sort_order, id`,
        [contractId, group]
      );
      for (let i = 0; i < remaining.length; i++) {
        await window.api.db.run(
          `UPDATE contract_items SET sort_order = ? WHERE id = ?`,
          [i + 1, remaining[i].id]
        );
      }
    }

    await recalcContractAmount();
    setBatchDeleteSelected({});
    setShowBatchDeleteModal(false);
    loadData();
  }, [batchDeleteSelected, shippedMap, contractId, recalcContractAmount, loadData]);

  const openNewItemModal = (isSupplement = 0) => {
    setEditingItem(null);
    resetItemForm();
    setItemForm(prev => ({ ...prev, is_supplement: isSupplement }));
    setShowItemModal(true);
  };

  const resetItemForm = () => {
    setItemForm({
      category: '', name: '', spec: '', unit: '', quantity: 0,
      unit_price: 0, total_price: 0, remark: '', is_supplement: 0,
    });
  };

  const handleExportItems = async () => {
    try {
      const rows = [
        ['序号', '系统分类', '设备名称', '规格型号', '单位', '合同数量', '单价', '总价', '已发货', '已安装', '标记(0普通/1合同外/2增补)', '备注'],
        ...items.map((item, idx) => [
          idx + 1,
          item.category || '',
          item.name, item.spec || '', item.unit || '',
          item.quantity, item.unit_price, item.total_price,
          shippedMap[item.id] || 0, installedMap[item.id] || 0,
          ({ 0: '普通', 1: '合同外', 2: '增补' })[item.is_supplement],
          item.remark || '',
        ]),
      ];
      const savedPath = await window.api.excel.generateWorkbook({
        sheets: [{ name: '合同清单', rows, widths: [
          { wch: 6 }, { wch: 10 }, { wch: 18 }, { wch: 14 }, { wch: 6 },
          { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 8 }, { wch: 8 },
          { wch: 8 }, { wch: 20 }
        ] }],
        defaultName: `${contract.name}_合同清单.xlsx`,
      });
      if (savedPath) alert('已导出: ' + savedPath);
    } catch (e) {
      alert('导出失败: ' + (e.message || e));
    }
  };

  const handleImportItems = async () => {
    try {
      const filePath = await window.api.dialog.selectExcel();
      if (!filePath) return;

      const rows = await window.api.excel.parseWorkbook(filePath);

      if (rows.length < 2) {
        alert('Excel文件为空或格式不正确');
        return;
      }

      const toInsert = [];
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        if (!row || !row[2]) continue;
        const name = String(row[2] || '').trim();
        if (!name) continue;
        const supplementRaw = String(row[10] || '').trim().toLowerCase();
        const markerMap = {
          '普通': 0, 'regular': 0, 'normal': 0, '0': 0,
          '合同外': 1, '外': 1, 'outside': 1, '1': 1,
          '增补': 2, '补': 2, 'supplement': 2, '是': 2, 'yes': 2, 'true': 2, '2': 2,
        };
        toInsert.push({
          category: String(row[1] || '').trim(),
          name,
          spec: String(row[3] || ''),
          unit: String(row[4] || ''),
          quantity: Number(row[5]) || 0,
          unit_price: Number(row[6]) || 0,
          remark: String(row[11] || ''),
          isSupplement: markerMap[supplementRaw] ?? 0,
        });
      }

      if (toInsert.length === 0) {
        alert('没有找到有效数据');
        return;
      }

      // 按 is_supplement 分组计算起始 sort_order（三组：普通=0, 合同外=1, 增补=2）
      const regularItems = items.filter(it => it.is_supplement === 0);
      const outsideItems = items.filter(it => it.is_supplement === 1);
      const suppItems = items.filter(it => it.is_supplement === 2);
      let regularOrder = (regularItems.length > 0 ? Math.max(...regularItems.map(it => it.sort_order || 0)) : 0) + 1;
      let outsideOrder = (outsideItems.length > 0 ? Math.max(...outsideItems.map(it => it.sort_order || 0)) : 0) + 1;
      let supplementOrder = (suppItems.length > 0 ? Math.max(...suppItems.map(it => it.sort_order || 0)) : 0) + 1;

      for (let i = 0; i < toInsert.length; i++) {
        const item = toInsert[i];
        const sortOrder = item.isSupplement === 1 ? outsideOrder++ : item.isSupplement === 2 ? supplementOrder++ : regularOrder++;
        await window.api.db.run(
          `INSERT INTO contract_items (contract_id, sort_order, category, name, spec, unit, quantity, unit_price, total_price, is_supplement, remark)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [contractId, sortOrder, item.category, item.name, item.spec, item.unit,
           item.quantity, item.unit_price, item.quantity * item.unit_price, item.isSupplement, item.remark]
        );
      }

      await recalcContractAmount();
      loadData();
      alert(`成功导入 ${toInsert.length} 项设备`);
    } catch (e) {
      alert('导入失败: ' + (e.message || e));
    }
  };

  if (error) {
    return (
      <div>
        <Link to={`/?contractId=${contractId}`} style={{ color: '#1a237e', fontSize: 13 }}>← 返回总览</Link>
        <div className="card mt-8" style={{ borderLeft: '4px solid #c62828' }}>
          <p style={{ color: '#c62828' }}>{error}</p>
          <button className="btn btn-primary mt-8" onClick={loadData}>重试</button>
        </div>
      </div>
    );
  }

  if (loading || !contract) {
    return <div className="card"><p>加载中...</p></div>;
  }

  const totalShippedValue = items.reduce((sum, item) => sum + (shippedMap[item.id] || 0) * item.unit_price, 0);
  const totalInstalledValue = items.reduce((sum, item) => sum + (installedMap[item.id] || 0) * item.unit_price, 0);

  return (
    <div>
      <Link to={`/?contractId=${contractId}`} style={{ color: '#1a237e', fontSize: 13 }}>← 返回总览</Link>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '8px 0 16px' }}>
        <h2 style={{ fontSize: 18 }}>{contract.name}</h2>
        <div className="flex gap-8">
          <button className="btn btn-sm" onClick={() => {
            setContractEditForm({
              name: contract.name || '',
              contract_no: contract.contract_no || '',
              client_name: contract.client_name || '',
              signing_org: contract.signing_org || '',
              delivery_address: contract.delivery_address || '',
              contact_person: contract.contact_person || '',
              our_rep: contract.our_rep || '',
              project_overview: contract.project_overview || '',
            });
            setShowContractEditModal(true);
          }}>编辑项目信息</button>
          <button className="btn btn-danger btn-sm" onClick={() => {
            setDeleteConfirmInput('');
            setShowDeleteModal(true);
          }}>删除项目</button>
        </div>
      </div>

      {showContractEditModal && renderContractEditModal()}
      {showDeleteModal && renderDeleteConfirmModal()}

      <div className="tab-bar">
        {TABS.map(tab => (
          <div
            key={tab.key}
            className={`tab-item ${activeTab === tab.key ? 'active' : ''}`}
            onClick={() => setActiveTab(tab.key)}
          >
            {tab.label}
          </div>
        ))}
      </div>

      {activeTab === 'items' && renderItemsTab()}
      {activeTab === 'shipments' && (
        <ShipmentsTab contractId={contractId} items={items} onDataChange={loadData} />
      )}
      {activeTab === 'installations' && (
        <InstallationsTab contractId={contractId} items={items} onDataChange={loadData} />
      )}
      {activeTab === 'outsource' && (
        <OutsourceTab contractId={contractId} onDataChange={loadData} />
      )}
      {activeTab === 'credentials' && (
        <CredentialsTab contractId={contractId} onDataChange={loadData} />
      )}
      {activeTab === 'shipment-report' && (
        <ShipmentReport contractId={contractId} items={items} />
      )}
      {activeTab === 'install-report' && (
        <InstallReport contractId={contractId} items={items} />
      )}
      {activeTab !== 'items' && activeTab !== 'shipments' && activeTab !== 'installations' && activeTab !== 'outsource' && activeTab !== 'credentials' && activeTab !== 'shipment-report' && activeTab !== 'install-report' && (
        <div className="card" style={{ textAlign: 'center', padding: 40, color: '#999' }}>
          功能开发中...
        </div>
      )}

      {renderItemModal()}
      {renderBatchMarkerModal()}
      {renderBatchDeleteConfirmModal()}
    </div>
  );

  async function handleSaveContractEdit() {
    try {
      await window.api.contract.update({ id: contractId, fields: contractEditForm });
      setShowContractEditModal(false);
      loadData();
    } catch (e) {
      alert('保存失败: ' + (e.message || e));
    }
  };

  function renderContractEditModal() {
    return (
      <div className="modal-overlay">
        <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 520 }}>
          <div className="modal-header">
            <span>编辑项目信息</span>
            <button className="btn btn-sm" onClick={() => setShowContractEditModal(false)}>✕</button>
          </div>
          <div className="modal-body">
            <div className="form-group">
              <label>项目名称</label>
              <input placeholder="项目名称" value={contractEditForm.name || ''}
                onChange={e => setContractEditForm(prev => ({ ...prev, name: e.target.value }))} />
            </div>
            <div className="form-group">
              <label>合同编号</label>
              <input placeholder="合同编号" value={contractEditForm.contract_no || ''}
                onChange={e => setContractEditForm(prev => ({ ...prev, contract_no: e.target.value }))} />
            </div>
            <div className="form-group">
              <label>甲方单位名称</label>
              <input placeholder="甲方单位名称" value={contractEditForm.client_name || ''}
                onChange={e => setContractEditForm(prev => ({ ...prev, client_name: e.target.value }))} />
            </div>
            <div className="form-group">
              <label>签约单位</label>
              <input placeholder="签约单位" value={contractEditForm.signing_org || ''}
                onChange={e => setContractEditForm(prev => ({ ...prev, signing_org: e.target.value }))} />
            </div>
            <div className="form-group">
              <label>配送地址</label>
              <textarea placeholder="配送地址" rows={2} value={contractEditForm.delivery_address || ''}
                onChange={e => setContractEditForm(prev => ({ ...prev, delivery_address: e.target.value }))} />
            </div>
            <div className="form-group">
              <label>收货联系人</label>
              <input placeholder="收货联系人" value={contractEditForm.contact_person || ''}
                onChange={e => setContractEditForm(prev => ({ ...prev, contact_person: e.target.value }))} />
            </div>
            <div className="form-group">
              <label>乙方负责人</label>
              <input placeholder="乙方负责人" value={contractEditForm.our_rep || ''}
                onChange={e => setContractEditForm(prev => ({ ...prev, our_rep: e.target.value }))} />
            </div>
            <div className="form-group">
              <label>项目概况</label>
              <textarea placeholder="项目概况" rows={2} value={contractEditForm.project_overview || ''}
                onChange={e => setContractEditForm(prev => ({ ...prev, project_overview: e.target.value }))} />
            </div>
          </div>
          <div className="flex gap-8" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
            <button className="btn" onClick={() => setShowContractEditModal(false)}>取消</button>
            <button className="btn btn-primary" onClick={handleSaveContractEdit}>保存</button>
          </div>
        </div>
      </div>
    );
  }

  function renderDeleteConfirmModal() {
    const confirmed = deleteConfirmInput === contract.name;

    async function handleConfirmDelete() {
      if (!confirmed) return;
      await window.api.db.run('DELETE FROM contracts WHERE id = ?', [contractId]);
      window.location.hash = '#/?contractId=' + contractId;
    }

    return (
      <div className="modal-overlay" onClick={() => { setShowDeleteModal(false); setDeleteConfirmInput(''); }}>
        <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 460 }}>
          <div className="modal-header">
            <span>⚠️ 删除项目</span>
            <button className="btn btn-sm" onClick={() => { setShowDeleteModal(false); setDeleteConfirmInput(''); }}>✕</button>
          </div>
          <div className="modal-body">
            <p style={{ color: '#c62828', fontWeight: 500, marginBottom: 8 }}>
              此操作不可恢复！删除项目将同时删除：
            </p>
            <ul style={{ fontSize: 13, color: '#555', marginBottom: 16, paddingLeft: 18 }}>
              <li>所有合同清单项</li>
              <li>所有发货记录及附件</li>
              <li>所有安装记录及附件</li>
              <li>所有外协记录及附件</li>
              <li>所有账号密码记录及附件</li>
            </ul>
            <p style={{ fontSize: 13, marginBottom: 8 }}>
              请输入项目名称 <strong style={{ color: '#c62828' }}>{contract.name}</strong> 以确认删除：
            </p>
            <input
              style={{ width: '100%', padding: '8px 12px', border: '1px solid #ddd', borderRadius: 4, fontSize: 14 }}
              placeholder={`请输入「${contract.name}」`}
              value={deleteConfirmInput}
              onChange={e => setDeleteConfirmInput(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && confirmed) handleConfirmDelete(); }}
              autoFocus
            />
          </div>
          <div className="flex gap-8" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
            <button className="btn" onClick={() => { setShowDeleteModal(false); setDeleteConfirmInput(''); }}>取消</button>
            <button
              className="btn btn-danger"
              disabled={!confirmed}
              onClick={handleConfirmDelete}
              style={confirmed ? {} : { opacity: 0.45, cursor: 'not-allowed' }}
            >确认删除</button>
          </div>
        </div>
      </div>
    );
  }

  function renderItemsTab() {
    const hasItems = items.length > 0;

    // 批量删除选中状态
    const selectableItems = items.filter(i => !shippedMap[i.id]);
    const allSelectableChecked = selectableItems.length > 0 && selectableItems.every(i => batchDeleteSelected[i.id]);
    const someSelectableChecked = selectableItems.some(i => batchDeleteSelected[i.id]);
    const selectedCount = selectableItems.filter(i => batchDeleteSelected[i.id]).length;

    const handleToggleSelectAll = () => {
      const next = { ...batchDeleteSelected };
      const target = !allSelectableChecked;
      selectableItems.forEach(i => { next[i.id] = target; });
      setBatchDeleteSelected(next);
    };

    return (
      <div>
        <div className="toolbar">
          <div className="toolbar-left">
            <button className="btn btn-primary" onClick={() => openNewItemModal(MARKER.REGULAR)}>新增清单项</button>
            {items.some(i => i.is_supplement === MARKER.OUTSIDE_CONTRACT) && (
              <button className="btn" onClick={() => { setBatchMarkerSelected({}); setShowBatchMarkerModal(true); }}>批量更改标记</button>
            )}
            <button className="btn" onClick={handleImportItems}>导入Excel</button>
            <button className="btn" onClick={handleExportItems}>导出Excel</button>
            {selectedCount > 0 && (
              <button className="btn btn-danger" onClick={() => setShowBatchDeleteModal(true)}>
                批量删除 ({selectedCount})
              </button>
            )}
          </div>
          <div className="toolbar-right">
            <button className="btn btn-success" onClick={() => setActiveTab('shipments')}>记录发货</button>
            <button className="btn btn-success" onClick={() => setActiveTab('installations')}>记录安装</button>
            <button className="btn btn-success" onClick={() => setActiveTab('outsource')}>记录外协</button>
          </div>
        </div>

        {!hasItems ? (
          <div className="empty-state">
            <p>暂无清单项，点击导入Excel或手动添加</p>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th style={{ width: 40, textAlign: 'center' }}>
                    <input type="checkbox"
                      ref={el => { if (el) el.indeterminate = someSelectableChecked && !allSelectableChecked; }}
                      checked={allSelectableChecked}
                      onChange={handleToggleSelectAll}
                      style={{ width: 'auto', cursor: 'pointer' }} />
                  </th>
                  <th style={{ width: 40, textAlign: 'center' }}>序号</th>
                  <th>系统分类</th>
                  <th>设备名称</th>
                  <th>规格型号</th>
                  <th>单位</th>
                  <th style={{ textAlign: 'right' }}>合同数量</th>
                  <th style={{ textAlign: 'right' }}>单价</th>
                  <th style={{ textAlign: 'right' }}>总价</th>
                  <th style={{ textAlign: 'center' }}>已发货</th>
                  <th style={{ textAlign: 'center' }}>已安装</th>
                  <th>备注</th>
                  <th style={{ width: 100 }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item, idx) => {
                  const shipped = shippedMap[item.id] || 0;
                  const installed = installedMap[item.id] || 0;
                  const markerInfo = getItemMarkerInfo(item.is_supplement);
                  return (
                    <tr key={item.id} style={{
                        ...(markerInfo.bgColor ? { background: markerInfo.bgColor } : undefined),
                        ...(batchDeleteSelected[item.id] ? { background: '#ffebee' } : undefined),
                      }}>
                      <td style={{ textAlign: 'center' }}>
                        {shipped > 0 ? (
                          <input type="checkbox" disabled title="该设备已有发货记录，不能删除"
                            style={{ width: 'auto', cursor: 'not-allowed', opacity: 0.35 }} />
                        ) : (
                          <input type="checkbox" checked={!!batchDeleteSelected[item.id]}
                            style={{ width: 'auto', cursor: 'pointer' }}
                            onChange={e => setBatchDeleteSelected(prev => ({ ...prev, [item.id]: e.target.checked }))} />
                        )}
                      </td>
                      <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                      <td>
                        {markerInfo.prefix && <span style={{ color: markerInfo.textColor }}>{markerInfo.prefix}</span>}
                        {item.category}
                      </td>
                      <td>{item.name}</td>
                      <td style={{ color: '#888' }}>{item.spec}</td>
                      <td style={{ textAlign: 'center' }}>{item.unit}</td>
                      <td style={{ textAlign: 'right' }}>{item.quantity}</td>
                      <td style={{ textAlign: 'right' }}>{formatCurrency(item.unit_price)}</td>
                      <td style={{ textAlign: 'right' }}>{formatCurrency(item.total_price)}</td>
                      <td style={{ textAlign: 'center' }}>{shipped || '-'}</td>
                      <td style={{ textAlign: 'center' }}>{installed || '-'}</td>
                      <td style={{ color: '#888', maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.remark || ''}>{item.remark || ''}</td>
                      <td>
                        <button className="btn btn-sm" onClick={() => handleEditItem(item)}>编辑</button>
                        <button className="btn btn-sm btn-danger" style={{ marginLeft: 4 }} onClick={() => handleDeleteItem(item)}>删除</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr style={{ background: '#fff8e1', fontWeight: 600 }}>
                  <td colSpan={6} style={{ textAlign: 'right' }}>合计</td>
                  <td style={{ textAlign: 'right' }}>{items.reduce((s, i) => s + i.quantity, 0)}</td>
                  <td></td>
                  <td style={{ textAlign: 'right' }}>{formatCurrency(contract.contract_amount)}</td>
                  <td style={{ textAlign: 'right', color: '#2e7d32' }}>{formatCurrency(totalShippedValue)}</td>
                  <td style={{ textAlign: 'right', color: '#e65100' }}>{formatCurrency(totalInstalledValue)}</td>
                  <td></td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    );
  }

  function renderItemModal() {
    if (!showItemModal) return null;
    const isEdit = !!editingItem;
    const title = editingItem ? '编辑清单项' : '新增清单项';

    return (
      <div className="modal-overlay" onClick={() => setShowItemModal(false)}>
        <div className="modal-content" onClick={e => e.stopPropagation()}>
          <div className="modal-header">
            <span>{title}</span>
            <button className="btn btn-sm" onClick={() => setShowItemModal(false)}>✕</button>
          </div>
          <div className="form-row">
            <div className="form-group">
              <label>系统分类</label>
              <input value={itemForm.category} onChange={e => setItemForm(p => ({ ...p, category: e.target.value }))} placeholder="如：监控" />
            </div>
            <div className="form-group">
              <label>单位</label>
              <input value={itemForm.unit} onChange={e => setItemForm(p => ({ ...p, unit: e.target.value }))} placeholder="如：台" />
            </div>
          </div>
          <div className="form-group">
            <label>设备名称 *</label>
            <input value={itemForm.name} onChange={e => setItemForm(p => ({ ...p, name: e.target.value }))} placeholder="请输入设备名称" autoFocus />
          </div>
          <div className="form-group">
            <label>规格型号</label>
            <input value={itemForm.spec} onChange={e => setItemForm(p => ({ ...p, spec: e.target.value }))} placeholder="如：DS-2CD2T47" />
          </div>
          <div className="form-row">
            <div className="form-group">
              <label>数量</label>
              <input
                type="number"
                min="0"
                step="0.0001"
                value={itemForm.quantity}
                onChange={e => setItemForm(p => ({ ...p, quantity: Math.max(0, Number(e.target.value) || 0) }))}
              />
            </div>
            <div className="form-group">
              <label>单价</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={itemForm.unit_price}
                onChange={e => setItemForm(p => ({ ...p, unit_price: Math.max(0, Number(e.target.value) || 0) }))}
              />
            </div>
            <div className="form-group">
              <label>总价</label>
              <input type="number" value={itemForm.quantity * itemForm.unit_price} disabled style={{ background: '#f5f5f5' }} />
            </div>
          </div>
          <div className="form-group">
            <label>备注</label>
            <textarea value={itemForm.remark} onChange={e => setItemForm(p => ({ ...p, remark: e.target.value }))} />
          </div>
          <div className="form-group">
            <label>标记类型</label>
            <select value={itemForm.is_supplement} onChange={e => {
              const newVal = Number(e.target.value);
              if (editingItem && (shippedMap[editingItem.id] || installedMap[editingItem.id])) {
                if (!window.confirm('该设备已有发货/安装记录，更改标记可能影响报表分类，确定继续？')) return;
              }
              setItemForm(p => ({ ...p, is_supplement: newVal }));
            }}>
              <option value={0}>普通</option>
              <option value={1}>合同外</option>
              <option value={2}>增补</option>
            </select>
          </div>
          <div className="flex gap-8" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
            <button className="btn" onClick={() => setShowItemModal(false)}>取消</button>
            <button className="btn btn-primary" onClick={handleSaveItem} disabled={!itemForm.name.trim()}>保存</button>
          </div>
        </div>
      </div>
    );
  }

  function renderBatchMarkerModal() {
    if (!showBatchMarkerModal) return null;
    const outsideItems = items.filter(i => i.is_supplement === MARKER.OUTSIDE_CONTRACT);

    const allChecked = outsideItems.length > 0 && outsideItems.every(i => batchMarkerSelected[i.id]);
    const someChecked = outsideItems.some(i => batchMarkerSelected[i.id]);
    const selectedCount = outsideItems.filter(i => batchMarkerSelected[i.id]).length;

    const handleToggleAll = () => {
      const next = { ...batchMarkerSelected };
      const target = !allChecked;
      outsideItems.forEach(i => { next[i.id] = target; });
      setBatchMarkerSelected(next);
    };

    const handleBatchConfirm = async () => {
      const ids = outsideItems.filter(i => batchMarkerSelected[i.id]).map(i => i.id);
      if (ids.length === 0) return;

      // 外转补：sort_order 排在现有增补项后面
      const existingSupplements = items.filter(i => i.is_supplement === MARKER.SUPPLEMENT);
      let nextSortOrder = existingSupplements.length > 0
        ? Math.max(...existingSupplements.map(i => i.sort_order || 0)) + 1
        : 1;

      for (const id of ids) {
        await window.api.db.run(
          `UPDATE contract_items SET is_supplement = ?, sort_order = ? WHERE id = ?`,
          [MARKER.SUPPLEMENT, nextSortOrder++, id]
        );
      }

      setShowBatchMarkerModal(false);
      setBatchMarkerSelected({});
      loadData();
    };

    return (
      <div className="modal-overlay" onClick={() => setShowBatchMarkerModal(false)}>
        <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 600 }}>
          <div className="modal-header">
            <span>批量更改标记 — 合同外 → 增补</span>
            <button className="btn btn-sm" onClick={() => setShowBatchMarkerModal(false)}>✕</button>
          </div>
          <table style={{ fontSize: 12 }}>
            <thead>
              <tr>
                <th style={{ width: 40, textAlign: 'center' }}>
                  <input type="checkbox"
                    ref={el => { if (el) el.indeterminate = someChecked && !allChecked; }}
                    checked={allChecked}
                    onChange={handleToggleAll}
                    style={{ width: 'auto' }} />
                </th>
                <th>设备名称</th>
                <th>规格</th>
                <th style={{ textAlign: 'right' }}>数量</th>
              </tr>
            </thead>
            <tbody>
              {outsideItems.map(item => (
                <tr key={item.id}>
                  <td style={{ textAlign: 'center' }}>
                    <input type="checkbox" checked={!!batchMarkerSelected[item.id]}
                      style={{ width: 'auto' }}
                      onChange={e => setBatchMarkerSelected(prev => ({ ...prev, [item.id]: e.target.checked }))} />
                  </td>
                  <td>{item.name}</td>
                  <td style={{ color: '#888' }}>{item.spec}</td>
                  <td style={{ textAlign: 'right' }}>{item.quantity}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {outsideItems.length === 0 && <p style={{ textAlign: 'center', color: '#999', padding: 20 }}>暂无合同外设备</p>}
          <div style={{ marginTop: 8, fontSize: 12, color: '#666' }}>
            已选 {selectedCount} 项
          </div>
          <div className="flex gap-8" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
            <button className="btn" onClick={() => setShowBatchMarkerModal(false)}>取消</button>
            <button className="btn btn-primary" onClick={handleBatchConfirm} disabled={selectedCount === 0}>确定</button>
          </div>
        </div>
      </div>
    );
  }

  function renderBatchDeleteConfirmModal() {
    if (!showBatchDeleteModal) return null;

    const deletableItems = items.filter(i => batchDeleteSelected[i.id] && !shippedMap[i.id]);
    const skippedItems = items.filter(i => batchDeleteSelected[i.id] && shippedMap[i.id]);

    return (
      <div className="modal-overlay" onClick={() => setShowBatchDeleteModal(false)}>
        <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 600 }}>
          <div className="modal-header">
            <span>批量删除清单项</span>
            <button className="btn btn-sm" onClick={() => setShowBatchDeleteModal(false)}>✕</button>
          </div>

          <div className="modal-body">
            <p style={{ color: '#c62828', fontWeight: 500, marginBottom: 8 }}>
              确定要删除以下 {deletableItems.length} 项设备吗？此操作不可恢复。
            </p>

            {skippedItems.length > 0 && (
              <p style={{ color: '#e65100', fontSize: 12, marginBottom: 8 }}>
                以下 {skippedItems.length} 项已有发货记录，将被自动跳过：{skippedItems.map(i => i.name).join('、')}
              </p>
            )}

            <table style={{ fontSize: 12, marginTop: 8 }}>
              <thead>
                <tr>
                  <th>设备名称</th>
                  <th>规格</th>
                  <th style={{ textAlign: 'right' }}>数量</th>
                  <th style={{ textAlign: 'right' }}>总价</th>
                </tr>
              </thead>
              <tbody>
                {deletableItems.map(item => (
                  <tr key={item.id}>
                    <td>{item.name}</td>
                    <td style={{ color: '#888' }}>{item.spec || '-'}</td>
                    <td style={{ textAlign: 'right' }}>{item.quantity}</td>
                    <td style={{ textAlign: 'right' }}>{formatCurrency(item.total_price)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            {deletableItems.length === 0 && (
              <p style={{ textAlign: 'center', color: '#999', padding: 20 }}>
                没有可删除的项目（所选项目均已有发货记录）
              </p>
            )}
          </div>

          <div className="flex gap-8" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
            <button className="btn" onClick={() => setShowBatchDeleteModal(false)}>取消</button>
            <button
              className="btn btn-danger"
              onClick={handleBatchDeleteItems}
              disabled={deletableItems.length === 0}
            >
              确认删除 ({deletableItems.length})
            </button>
          </div>
        </div>
      </div>
    );
  }
}
