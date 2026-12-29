import React, { useEffect, useState } from 'react';
import DataTable, { TruncatedText } from '../components/DataTable';
import Button from '../components/ui/Button';
import SearchInput from '../components/SearchInput';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import UnitFormModal from '../components/UnitFormModal';
import InlineNotice, { useNotice } from '../components/InlineNotice';

/**
 * SettingsUnitsPage —— 基础设置 · 外协单位库（v17，全局页面）
 *
 * 口径（用户 2026-12-29 定稿）：
 * · 全 app 共享，不分项目不分合同；列表 5 列（名称 / 联系人 / 电话 / 状态 / 操作）；
 * · 历史外协记录的自由文本单位名在 **v17 迁移**里一次性去重导入（无提示条、无行内来源标签，
 *   列表直接呈现）；老记录原文不改写；
 * · 「停用 / 启用」每行恒在（与删除解耦）；「删除」仅未被引用的单位显示（应用内确认弹窗）；
 * · 停用后新记录不可选（picker 隐藏），历史单据按名称快照原样显示；
 * · 工具栏已有主按钮「新增单位」，空态不再重复放按钮。
 */
export default function SettingsUnitsPage() {
  const [units, setUnits] = useState([]);
  const [kw, setKw] = useState('');
  // undefined = 弹窗关；null = 新增；对象 = 编辑
  const [formUnit, setFormUnit] = useState(undefined);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [notice, setNotice] = useNotice();

  const load = async () => {
    try {
      const rows = await window.api.outsourceUnit.list();
      setUnits(rows || []);
    } catch (e) {
      setNotice({ type: 'danger', text: '加载单位库失败：' + (e.message || e) });
    }
  };
  useEffect(() => { load(); }, []);

  const filtered = kw
    ? units.filter((u) => (u.name || '').includes(kw) || String(u.contact || '').includes(kw))
    : units;

  const toggleActive = async (u) => {
    const next = u.is_active ? 0 : 1;
    try {
      await window.api.outsourceUnit.setStatus({ id: u.id, isActive: next });
      await load();
      setNotice({
        type: 'info',
        text: next ? '已启用' : '已停用：新记录不可选，历史单据不受影响',
      });
    } catch (e) {
      setNotice({ type: 'danger', text: e.message || '操作失败' });
    }
  };

  const doDelete = async () => {
    const target = deleteTarget;
    setDeleteTarget(null);
    try {
      await window.api.outsourceUnit.remove({ id: target.id });
      await load();
      setNotice({ type: 'info', text: '已删除' });
    } catch (e) {
      // 并发引用（刚有单据选了它）：service 层拒绝，提示条展示
      setNotice({ type: 'danger', text: e.message || '删除失败' });
    }
  };

  const columns = [
    {
      key: 'name',
      title: '名称',
      width: 32,
      render: (u) => <TruncatedText text={u.name} className="cell-strong" />,
    },
    {
      key: 'contact',
      title: '联系人',
      width: 14,
      render: (u) => (u.contact ? <TruncatedText text={u.contact} /> : <span className="cell-muted">—</span>),
    },
    {
      key: 'phone',
      title: '电话',
      width: 20,
      render: (u) => (u.phone ? <TruncatedText text={u.phone} /> : <span className="cell-muted">—</span>),
    },
    {
      key: 'status',
      title: '状态',
      width: 10,
      render: (u) => (u.is_active
        ? <span className="tag tag-green">启用</span>
        : <span className="tag tag-gray">停用</span>),
    },
    {
      key: 'ops',
      title: '操作',
      width: 24,
      resizable: false,
      render: (u) => (
        <div className="row-actions">
          <Button size="sm" onClick={() => setFormUnit(u)}>编辑</Button>
          <Button size="sm" onClick={() => toggleActive(u)}>{u.is_active ? '停用' : '启用'}</Button>
          {/* 删除与停用解耦：仅未被引用时给删除（应用内确认）；被引用行禁删 */}
          {!u.referenced && (
            <Button size="sm" variant="danger" onClick={() => setDeleteTarget(u)}>删除</Button>
          )}
        </div>
      ),
    },
  ];

  if (units.length === 0 && formUnit === undefined && !deleteTarget) {
    return (
      <div>
        <div className="toolbar toolbar-sticky">
          <div className="toolbar-left">
            <Button variant="primary" onClick={() => setFormUnit(null)}>新增单位</Button>
            <SearchInput value={kw} onChange={setKw} placeholder="搜索单位、联系人" label="搜索外协单位" />
          </div>
        </div>
        <InlineNotice notice={notice} onClose={() => setNotice(null)} />
        {/* 工具栏已有主按钮，空态不再重复放「新增单位」（按钮入口收敛口径） */}
        <div className="empty-state"><p>暂无外协单位</p></div>
      </div>
    );
  }

  return (
    <div>
      <div className="toolbar toolbar-sticky">
        <div className="toolbar-left">
          <Button variant="primary" onClick={() => setFormUnit(null)}>新增单位</Button>
          <SearchInput value={kw} onChange={setKw} placeholder="搜索单位、联系人" label="搜索外协单位" />
        </div>
      </div>

      {/* 弹窗打开时让位给弹窗内挂载点（同一条提示不渲染两次） */}
      {formUnit === undefined && !deleteTarget && (
        <InlineNotice notice={notice} onClose={() => setNotice(null)} />
      )}

      <DataTable
        tableId="outsource-units"
        columns={columns}
        rows={filtered}
        rowKey="id"
        rowClassName={(u) => (u.is_active ? undefined : 'row-disabled')}
        testId="outsource-units-table"
      />

      {formUnit !== undefined && (
        <UnitFormModal
          unit={formUnit}
          onClose={() => setFormUnit(undefined)}
          onSaved={async (u) => {
            const wasEdit = !!formUnit;
            setFormUnit(undefined);
            await load();
            setNotice({ type: 'info', text: wasEdit ? '已保存' : '已新增单位「' + u.name + '」' });
          }}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          open
          title="删除外协单位"
          message={<span>确定删除 <strong>{deleteTarget.name}</strong> 吗？</span>}
          detail="该单位未被任何外协记录引用；删除只移除单位库条目，不影响历史记录。此操作不可恢复。"
          confirmText="确认删除"
          onConfirm={doDelete}
          onClose={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}
