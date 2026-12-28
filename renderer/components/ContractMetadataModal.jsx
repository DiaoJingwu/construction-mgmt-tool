import React, { useEffect, useState } from 'react';
import Modal from './ui/Modal';
import TextField from './ui/TextField';
import Button from './ui/Button';
import { ModalNotice } from './InlineNotice';

/**
 * ContractMetadataModal — 合同元数据弹窗（新建 / 编辑共用）
 *
 * 从 ContractDetail 页内联版本抽取而来，DOM 语义保持不变（被既有测试钉死：
 * 9 个字段的 label / placeholder、「编辑项目信息」标题、「取消」「保存」按钮）。
 *
 * 第二阶段第二批：外壳换成 ui/Modal（astryx Dialog 承担顶层渲染 / 焦点陷阱 /
 * 禁 Esc / 禁蒙版关闭），字段换成 ui/TextField，按钮换成 ui/Button。
 * 三段式骨架（.modal-header / .modal-body / .form-actions）与类名钩子全部保留，
 * 视觉仍由项目 CSS 负责 —— astryx 的视觉接管留到单独评审。
 *
 * mode='create'：先 contract.create({name})，再 contract.update 补全其余元数据。
 * mode='edit'  ：只 contract.update。
 */
const FIELDS = [
  { key: 'name', label: '项目名称', placeholder: '项目名称', type: 'input', required: true },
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
  const [error, setError] = useState(null);

  useEffect(() => {
    setForm(initialForm(contract));
    setError(null);
  }, [contract]);

  const handleSave = async () => {
    if (saving) return;
    if (!form.name.trim()) {
      setError('请输入项目名称');
      return;
    }
    setSaving(true);
    setError(null);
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
      setError('保存失败: ' + (e.message || e));
    } finally {
      setSaving(false);
    }
  };

  const handleFieldChange = (key) => (e) => {
    setForm(prev => ({ ...prev, [key]: e.target.value }));
    setError(null);
  };

  return (
    <Modal
      title={isCreate ? '新增项目' : '编辑项目信息'}
      size="md"
      onClose={onClose}
      topNotice={<ModalNotice notice={error ? { type: 'danger', text: error } : null} onClose={() => setError(null)} />}
      footer={
        <div className="form-actions">
          <Button onClick={onClose}>取消</Button>
          <Button variant="primary" onClick={handleSave} disabled={saving}>保存</Button>
        </div>
      }
    >
      {FIELDS.map(f => (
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
      ))}
    </Modal>
  );
}
