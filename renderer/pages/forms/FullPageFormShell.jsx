/**
 * FullPageFormShell —— 整页表单统一骨架（需求③ 2026-12-30；六表单重设计口径①②④）
 *
 * 页头 = 标题 + 取消 + 保存：
 *   · 「← 返回」按钮与模式副标题已撤（口径①④）——「取消」是唯一显式退出，
 *     dirty 时弹应用内 ConfirmDialog「尚未保存」，「继续编辑」/ ✕ / Esc 留在页面，
 *     「确定离开」才放弃编辑。错误态 / 归档态的两枚兜底「返回」在 RecordFormPage 保留。
 *   · 路由级守卫（口径②）：本壳把 dirty 快照 provider 注册进 utils/navGuard，
 *     dirty 时侧栏模块 / 顶栏项目切换 / 品牌首页的导航意图被拦下，弹同款确认框。
 *
 * 形态约定（整页表单不是弹窗）：无遮罩、尺寸随窗口；操作反馈走全局 Toast；
 * 保存 / 取消在页头右侧，无底部弹窗条。
 */
import React, { useEffect, useRef, useState } from 'react';
import Button from '../../components/ui/Button';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import {
  registerFormDirty,
  subscribeNavGuard,
  hasPendingIntent,
  resolvePendingIntent,
} from '../../utils/navGuard';

export default function FullPageFormShell({
  title,
  dirty = false,
  onExit,
  onSave,
  saveDisabled = false,
  saving = false,
  saveText = '保存',
  children,
}) {
  const [confirmLeave, setConfirmLeave] = useState(false);
  // 本页最新 dirty 值：导航入口与守卫弹窗经 ref 读取，避免注册闭包吃旧值
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  // 被路由守卫拦下的导航意图 → 弹同款「尚未保存」确认（口径②）
  const [navBlocked, setNavBlocked] = useState(false);

  useEffect(() => {
    const unregister = registerFormDirty(() => dirtyRef.current);
    const unsubscribe = subscribeNavGuard(() => setNavBlocked(hasPendingIntent()));
    setNavBlocked(hasPendingIntent());
    return () => {
      unregister();
      unsubscribe();
    };
  }, []);

  /** 取消：唯一显式退出——有未保存内容先弹应用内确认框，确认才离开。 */
  const requestExit = () => {
    if (dirtyRef.current) setConfirmLeave(true);
    else onExit?.();
  };

  return (
    <div className="pageform">
      <div className="pageform-head">
        <div className="pageform-title">{title}</div>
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
      {/* 路由级守卫（口径②）：侧栏 / 顶栏切走也拦，弹同款确认，确认后执行暂存导航 */}
      <ConfirmDialog
        open={navBlocked}
        title="尚未保存"
        message="当前填写的内容还没有保存，确定离开吗？"
        detail="离开后本次编辑的内容将丢失。"
        confirmText="确定离开"
        cancelText="继续编辑"
        onConfirm={() => resolvePendingIntent(true)}
        onClose={() => resolvePendingIntent(false)}
      />
    </div>
  );
}
