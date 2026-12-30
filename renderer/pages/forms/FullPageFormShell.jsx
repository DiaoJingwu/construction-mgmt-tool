/**
 * FullPageFormShell —— 整页表单统一骨架（需求③ 2026-12-30 定稿）
 *
 * 六处「新增/编辑」（发货 / 安装 / 外协录入 + 发货 / 安装验收上传 + 外协结算上传）
 * 从固定尺寸弹窗改为独立页面路由：页头（← 返回 + 标题 + 取消/保存）→ 头部字段区
 * → 主区（明细网格 / 文件区，吃满剩余整屏）。校验与保存链路不变，只换承载形态。
 *
 * 形态约定（原型 §三，明文豁免「弹窗只能 ✕ 关」——整页表单不是弹窗）：
 *   · 无遮罩、尺寸随窗口；关闭入口 = 页头「← 返回」与「取消」（两者等价，均放弃编辑）。
 *   · 未保存拦截：dirty 时点返回/取消 → 应用内确认框（ConfirmDialog），取消则留在页面。
 *   · 操作反馈仍走全局 Toast；页内不再有底部弹窗条——保存/取消上移到页头右侧。
 */
import React, { useState } from 'react';
import Button from '../../components/ui/Button';
import ConfirmDialog from '../../components/ui/ConfirmDialog';

export default function FullPageFormShell({
  title,
  modeHint = '',
  backLabel = '返回',
  dirty = false,
  onExit,
  onSave,
  saveDisabled = false,
  saving = false,
  saveText = '保存',
  children,
}) {
  const [confirmLeave, setConfirmLeave] = useState(false);

  /** 返回 / 取消同语义：有未保存内容先弹应用内确认框，确认才离开。 */
  const requestExit = () => {
    if (dirty) setConfirmLeave(true);
    else onExit?.();
  };

  return (
    <div className="pageform">
      <div className="pageform-head">
        <Button className="pageform-back" size="sm" onClick={requestExit}>← {backLabel}</Button>
        <div className="pageform-title">
          {title}
          {modeHint && <span className="mode">{modeHint}</span>}
        </div>
        <div className="pageform-actions">
          <Button onClick={requestExit}>取消</Button>
          <Button variant="primary" onClick={onSave} disabled={saveDisabled || saving}>
            {saving ? '保存中...' : saveText}
          </Button>
        </div>
      </div>
      {children}

      {/* 未保存离开确认：取消 / ✕ / Esc = 留在页面继续编辑，绝不丢内容 */}
      <ConfirmDialog
        open={confirmLeave}
        title="尚未保存"
        message="当前填写的内容还没有保存，确定离开吗？"
        detail="离开后本次编辑的内容将丢失。"
        confirmText="确定离开"
        cancelText="继续编辑"
        onConfirm={() => { setConfirmLeave(false); onExit?.(); }}
        onClose={() => setConfirmLeave(false)}
      />
    </div>
  );
}
