import React, { useEffect, useState } from 'react';
import Modal from './ui/Modal';
import Button from './ui/Button';
import SearchInput from './SearchInput';
import UnitFormModal from './UnitFormModal';
import { useNotice, ModalNotice } from './InlineNotice';

/**
 * UnitPickerModal —— 选择外协单位 picker（v17，外协录入弹窗内使用）
 *
 * · .modal-picker 三段式：头部 / 搜索条常驻 + 只有中间列表滚动 + 底部操作条常驻；
 * · 只能库选禁手输；**停用单位直接隐藏**（不置灰置底）—— 单位库页仍显示停用态并可启用；
 * · 「新增单位」入口唯一，在底部左下角；空态只留文案 + 纯文字引导（不放按钮）；
 * · 从本弹窗打开的单位表单用 z-unit-form-above-picker 浮于 picker 之上（层级见 global.css v17 段）；
 * · 新增保存后回 picker 自动选中新单位，并立即 onPicked 带出联系人 / 电话（调用方写入头部快照，可改）；
 * · 确认 = 应用选择并关闭；取消 / ✕ = 不改变原选择。
 */
export default function UnitPickerModal({ initialUnitId = null, onPicked, onClose }) {
  const [units, setUnits] = useState([]);
  const [kw, setKw] = useState('');
  const [pickId, setPickId] = useState(initialUnitId);
  const [showForm, setShowForm] = useState(false);
  const [notice, setNotice] = useNotice();

  const load = async () => {
    try {
      const rows = await window.api.outsourceUnit.list();
      // 停用单位在选择器里直接隐藏（已定口径）
      setUnits((rows || []).filter((u) => Number(u.is_active) !== 0));
    } catch (e) {
      setNotice({ type: 'danger', text: '加载单位列表失败：' + (e.message || e) });
    }
  };
  useEffect(() => { load(); }, []);

  const filtered = kw
    ? units.filter((u) => (u.name || '').includes(kw) || String(u.contact || '').includes(kw))
    : units;

  /** 从 picker 保存单位后：新单位入列 + 自动选中 + 立即带出（原型定稿行为）。 */
  const handleUnitSaved = (unit) => {
    setShowForm(false);
    setUnits((prev) => (prev.some((u) => u.id === unit.id)
      ? prev.map((u) => (u.id === unit.id ? { ...u, ...unit } : u))
      : [...prev, { ...unit, is_active: 1, referenced: false }]));
    setPickId(unit.id);
    onPicked && onPicked(unit);
  };

  const handleConfirm = () => {
    const u = units.find((x) => x.id === pickId);
    if (!u) {
      setNotice({ type: 'danger', text: '先选择一个外协单位' });
      return;
    }
    onPicked && onPicked(u);
    onClose();
  };

  return (
    <>
      <Modal
        variant="picker"
        size="md"
        className="z-unit-picker"
        contentClassName="unit-picker-modal"
        title="选择外协单位"
        onClose={onClose}
        topNotice={<ModalNotice notice={notice} onClose={() => setNotice(null)} />}
        footer={
          <div className="form-actions">
            <Button onClick={() => setShowForm(true)}>新增单位</Button>
            <span className="picker-actions-spacer" />
            <Button onClick={onClose}>取消</Button>
            <Button variant="primary" onClick={handleConfirm}>确认</Button>
          </div>
        }
      >
        <div className="picker-toolbar">
          <SearchInput
            value={kw}
            onChange={setKw}
            placeholder="搜索单位名称、联系人"
            label="搜索外协单位"
          />
        </div>
        {filtered.length === 0 ? (
          <p className="picker-empty">暂无外协单位，点左下角「新增单位」录入</p>
        ) : (
          <div className="modal-picker-list">
            <table>
              <thead>
                <tr>
                  <th className="col-check">选择</th>
                  <th>名称</th>
                  <th>联系人</th>
                  <th>电话</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((u) => (
                  <tr
                    key={u.id}
                    className={pickId === u.id ? 'row-selected' : undefined}
                    style={{ cursor: 'pointer' }}
                    onClick={() => { setPickId(u.id); setNotice(null); }}
                  >
                    <td className="col-check">
                      <input
                        type="radio"
                        name="unit-pick"
                        checked={pickId === u.id}
                        onChange={() => setPickId(u.id)}
                        aria-label={`选择 ${u.name}`}
                      />
                    </td>
                    <td className="cell-strong">{u.name}</td>
                    <td>{u.contact || '—'}</td>
                    <td className="num">{u.phone || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>

      {/* 嵌套层级：本表单浮于 picker 之上（z-unit-form-above-picker），保存后自动选中新单位 */}
      {showForm && (
        <UnitFormModal
          fromPicker
          onClose={() => setShowForm(false)}
          onSaved={handleUnitSaved}
        />
      )}
    </>
  );
}
