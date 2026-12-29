import React, { useState } from 'react';
import Modal from './ui/Modal';
import Button from './ui/Button';
import { useNotice, ModalNotice } from './InlineNotice';

/**
 * UnitFormModal —— 外协单位「新增 / 编辑」弹窗（v17）
 *
 * · 定宽 .modal-sm（460px）不随内容变；只能 ✕ / 取消 / 保存 关闭，点蒙版不关；
 * · 校验失败 / 保存失败一律进顶部提示框（ModalNotice，不改变弹窗外框尺寸），禁 alert；
 * · 层级：从 picker 打开时 fromPicker=true → z-unit-form-above-picker（浮于 picker 之上可操作）；
 *   单位库页独立打开 → z-unit-form（堆叠序 录入<单位独立<picker<单位from-picker，见 global.css）。
 *   关闭 = React 卸载，类名随节点消失，无「复位」残留。
 * · onSaved(unit) 回传保存后的 { id, name, contact, phone }，调用方决定是否自动选中 / 带出。
 */
export default function UnitFormModal({ unit = null, fromPicker = false, onClose, onSaved }) {
  const [name, setName] = useState(unit ? (unit.name || '') : '');
  const [contact, setContact] = useState(unit ? (unit.contact || '') : '');
  const [phone, setPhone] = useState(unit ? (unit.phone || '') : '');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useNotice();

  const handleSave = async () => {
    const cleanName = name.trim();
    const cleanContact = contact.trim();
    const cleanPhone = phone.trim();
    if (!cleanName) {
      setNotice({ type: 'danger', text: '请输入单位名称' });
      return;
    }
    setSaving(true);
    try {
      if (unit) {
        await window.api.outsourceUnit.update({ id: unit.id, name: cleanName, contact: cleanContact, phone: cleanPhone });
        onSaved && onSaved({ ...unit, name: cleanName, contact: cleanContact, phone: cleanPhone });
      } else {
        const created = await window.api.outsourceUnit.create({ name: cleanName, contact: cleanContact, phone: cleanPhone });
        onSaved && onSaved({ id: created.id, name: cleanName, contact: cleanContact, phone: cleanPhone });
      }
    } catch (e) {
      // 名称重复 / 保存失败：顶部提示框，弹窗尺寸不跳（用户可改完重试）
      setNotice({ type: 'danger', text: e.message || '保存失败' });
      setSaving(false);
    }
  };

  return (
    <Modal
      size="sm"
      className={fromPicker ? 'z-unit-form-above-picker' : 'z-unit-form'}
      contentClassName="unit-form-modal"
      title={unit ? '编辑单位' : '新增单位'}
      onClose={onClose}
      topNotice={<ModalNotice notice={notice} onClose={() => setNotice(null)} />}
      footer={
        <div className="form-actions">
          <Button onClick={onClose}>取消</Button>
          <Button variant="primary" onClick={handleSave} disabled={saving}>保存</Button>
        </div>
      }
    >
      <div className="form-group">
        <label htmlFor="unit-form-name">名称 *</label>
        <input
          id="unit-form-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="单位名称"
          autoFocus
        />
      </div>
      <div className="form-group">
        <label htmlFor="unit-form-contact">联系人</label>
        <input id="unit-form-contact" value={contact} onChange={(e) => setContact(e.target.value)} />
      </div>
      <div className="form-group">
        <label htmlFor="unit-form-phone">电话</label>
        <input id="unit-form-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </div>
    </Modal>
  );
}
