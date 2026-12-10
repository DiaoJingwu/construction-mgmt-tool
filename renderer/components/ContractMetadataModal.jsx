import React, { useEffect, useState } from 'react';

/**
 * ContractMetadataModal — 合同元数据弹窗（新建 / 编辑共用）
 *
 * 从 ContractDetail 页内联版本抽取而来，DOM 语义保持不变（被既有测试钉死：
 * 8 个字段的 label / placeholder、「编辑项目信息」标题、「取消」「保存」按钮）。
 *
 * mode='create'：先 contract.create({name})，再 contract.update 补全其余元数据。
 * mode='edit'  ：只 contract.update。
 */
const FIELDS = [
  { key: 'name', label: '项目名称', placeholder: '项目名称', type: 'input' },
  { key: 'contract_no', label: '合同编号', placeholder: '合同编号', type: 'input' },
  { key: 'client_name', label: '甲方单位名称', placeholder: '甲方单位名称', type: 'input' },
  { key: 'signing_org', label: '签约单位', placeholder: '签约单位', type: 'input' },
  { key: 'delivery_address', label: '配送地址', placeholder: '配送地址', type: 'textarea' },
  { key: 'contact_person', label: '收货联系人', placeholder: '收货联系人', type: 'input' },
  { key: 'contact_phone', label: '联系电话', placeholder: '联系电话', type: 'input' },
  { key: 'our_rep', label: '乙方负责人', placeholder: '乙方负责人', type: 'input' },
  { key: 'project_overview', label: '项目概况', placeholder: '项目概况', type: 'textarea' },
];

function initialForm(contract) {
  const form = {};
  for (const f of FIELDS) form[f.key] = (contract && contract[f.key]) || '';
  return form;
}

export default function ContractMetadataModal({ contract, mode = 'edit', onClose, onSaved }) {
  const isCreate = mode === 'create';
  const [form, setForm] = useState(() => initialForm(contract));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm(initialForm(contract));
  }, [contract]);

  const handleSave = async () => {
    if (saving) return;
    if (!form.name.trim()) {
      alert('请输入项目名称');
      return;
    }
    setSaving(true);
    try {
      if (isCreate) {
        const created = await window.api.contract.create({ name: form.name.trim() });
        const id = created && created.id;
        await window.api.contract.update({ id, fields: form });
        if (onSaved) onSaved({ id, created: true });
      } else {
        await window.api.contract.update({ id: contract.id, fields: form });
        if (onSaved) onSaved({ id: contract.id, created: false });
      }
      onClose();
    } catch (e) {
      alert('保存失败: ' + (e.message || e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal-content modal-md" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <span>{isCreate ? '新建项目' : '编辑项目信息'}</span>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          {FIELDS.map(f => (
            <div className="form-group" key={f.key}>
              <label>{f.label}</label>
              {f.type === 'textarea' ? (
                <textarea
                  placeholder={f.placeholder}
                  rows={2}
                  value={form[f.key]}
                  onChange={e => setForm(prev => ({ ...prev, [f.key]: e.target.value }))}
                />
              ) : (
                <input
                  placeholder={f.placeholder}
                  value={form[f.key]}
                  onChange={e => setForm(prev => ({ ...prev, [f.key]: e.target.value }))}
                />
              )}
            </div>
          ))}
        </div>
        <div className="form-actions">
          <button className="btn" onClick={onClose}>取消</button>
          <button className="btn btn-primary" onClick={handleSave} disabled={saving}>保存</button>
        </div>
      </div>
    </div>
  );
}
