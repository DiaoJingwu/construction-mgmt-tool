import React, { useEffect, useState } from 'react';
import Modal from './ui/Modal';
import TextField from './ui/TextField';
import Button from './ui/Button';
import { useNotice } from './Toast';

/**
 * ContractMetadataModal — 合同元数据弹窗（新建 / 编辑共用）
 *
 * 2026-12-30 布局改版（用户定稿，原型 docs/prototypes/fullpage-form-project-modal-20261230 ②方案）：
 * 保持 640px 弹窗、✕ 唯一关闭、底部「取消/保存」，只改字段排列与文案 ——
 * 短字段两两并排 4 行（.form-row），配送地址 / 项目概况两个长文本各独占一行。
 * 改名三处：签约单位→乙方单位名称、收货联系人→收货人姓名、联系电话→收货人联系方式；
 * 新增「甲方负责人」（client_rep，v18 迁移入库列，与乙方负责人并排第四行）。
 *
 * mode='create'：先 contract.create({name})，再 contract.update 补全其余元数据（保存流程不变）。
 * mode='edit'  ：只 contract.update。
 */
const FIELD_DEFS = [
  { key: 'name', label: '项目名称', placeholder: '项目名称', type: 'input', required: true },
  { key: 'contract_no', label: '合同编号', placeholder: '合同编号', type: 'input' },
  { key: 'client_name', label: '甲方单位名称', placeholder: '甲方单位名称', type: 'input' },
  { key: 'signing_org', label: '乙方单位名称', placeholder: '乙方单位名称', type: 'input' },
  { key: 'contact_person', label: '收货人姓名', placeholder: '收货人姓名', type: 'input' },
  { key: 'contact_phone', label: '收货人联系方式', placeholder: '收货人联系方式', type: 'input' },
  { key: 'client_rep', label: '甲方负责人', placeholder: '甲方负责人', type: 'input' },
  { key: 'our_rep', label: '乙方负责人', placeholder: '乙方负责人', type: 'input' },
  { key: 'delivery_address', label: '配送地址', placeholder: '配送地址', type: 'textarea' },
  { key: 'project_overview', label: '项目概况', placeholder: '项目概况', type: 'textarea' },
];
const FIELDS = Object.fromEntries(FIELD_DEFS.map((f) => [f.key, f]));

/** 行布局：四行并排 + 两个长文本独占一行（列顺序即 Tab 顺序）。 */
const ROWS = [
  ['name', 'contract_no'],
  ['client_name', 'signing_org'],
  ['contact_person', 'contact_phone'],
  ['client_rep', 'our_rep'],
  ['delivery_address'],
  ['project_overview'],
];

function initialForm(contract) {
  const form = {};
  for (const f of FIELD_DEFS) form[f.key] = (contract && contract[f.key]) || '';
  return form;
}

export default function ContractMetadataModal({ contract, mode = 'edit', onClose, onSaved }) {
  const isCreate = mode === 'create';
  const [form, setForm] = useState(() => initialForm(contract));
  const [saving, setSaving] = useState(false);
  // 弹窗内操作反馈走全局悬浮 Toast（重输即清）
  const [, setNotice] = useNotice();

  useEffect(() => {
    setForm(initialForm(contract));
  }, [contract]);

  const handleSave = async () => {
    if (saving) return;
    if (!form.name.trim()) {
      setNotice({ type: 'danger', text: '请输入项目名称' });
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
      setNotice({ type: 'danger', text: '保存失败: ' + (e.message || e) });
    } finally {
      setSaving(false);
    }
  };

  const handleFieldChange = (key) => (e) => {
    setForm(prev => ({ ...prev, [key]: e.target.value }));
    setNotice(null); // 重输即清（只清自己发起的那条 Toast）
  };

  const renderField = (key) => {
    const f = FIELDS[key];
    return (
      <div className="form-group" key={f.key}>
        <TextField
          label={f.label}
          placeholder={f.placeholder}
          required={!!f.required}
          multiline={f.type === 'textarea'}
          rows={2}
          value={form[f.key]}
          onChange={handleFieldChange(f.key)}
        />
      </div>
    );
  };

  return (
    <Modal
      title={isCreate ? '新增项目' : '编辑项目信息'}
      size="md"
      onClose={onClose}
      footer={
        <div className="form-actions">
          <Button onClick={onClose}>取消</Button>
          <Button variant="primary" onClick={handleSave} disabled={saving}>保存</Button>
        </div>
      }
    >
      {ROWS.map(row => (
        row.length > 1
          ? <div className="form-row" key={row[0]}>{row.map(renderField)}</div>
          : renderField(row[0])
      ))}
    </Modal>
  );
}
