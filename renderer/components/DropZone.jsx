import React from 'react';
import useDropImport, { IMAGE_EXTS, DOCUMENT_EXTS } from '../hooks/useDropImport';

/**
 * DropZone —— 拖拽上传区（共用实现，六个上传区不许各写一份）
 *
 * 行为（不变的安全模型）：
 *  - 拖入支持的文件 → 主进程一次异步导入（授权 + 复制进 data/files）→ 回调 onFiles
 *  - 拖入不支持的类型 → 可见提示（onError），不静默失败
 *  - 点击 → 系统对话框选文件 → 同样走一次异步导入（零同步 IPC）
 *
 * 两种形态（variant）：
 *  - 'zone'（默认）：弹窗里的虚线框拖拽区，点一下即选文件。
 *  - 'region'：整块区域就是拖拽区——项目文件列表容器 / 六表单「区即靶区」定稿形态
 *    （口径⑤：无独立通栏虚线框，空态一行引导）。列表容器维持 pickOnClick=false
 *    （点行 = 查看文件，不能被选择框抢走）；表单 region 传 pickOnClick=true，
 *    但落点在区内控件（缩略图 / 小叉 / 复选框 / 文件行）上的点击不触发选择。
 *
 * pickRef（新增）：把「打开系统选择器」句柄交给外部——表单区子标题行的「上传」
 * 按钮与点击区共用同一个选择入口，不再写第二份实现。
 */
export default function DropZone({
  testId,
  label,
  children,
  accept = IMAGE_EXTS,
  acceptLabel = '图片文件',
  invalidLabel = '图片文件',
  pickType = 'image',
  onFiles,
  onError,
  variant = 'zone',
  pickOnClick = true,
  onDragStateChange,
  className = '',
  pickRef,
}) {
  const drop = useDropImport({ accept, acceptLabel, invalidLabel, pickType, onFiles, onError });

  // 拖拽悬停状态回传给外层（列表区高亮提示用）
  React.useEffect(() => {
    if (onDragStateChange) onDragStateChange(drop.isDragOver);
  }, [drop.isDragOver, onDragStateChange]);

  // 对外暴露选择入口（表单区「上传」按钮走这里，保证同一实现）
  React.useEffect(() => {
    if (pickRef) pickRef.current = drop.handlePick;
  }, [pickRef, drop.handlePick]);

  const isRegion = variant === 'region';
  const classes = [
    'drop-zone',
    isRegion ? 'drop-region' : '',
    drop.isDragOver ? 'is-over' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  // 点击选文件：region 形态下，落点在区内控件 / 缩略图上的点击归各自交互
  const handleZoneClick = pickOnClick
    ? (e) => {
        if (
          isRegion &&
          e.target !== e.currentTarget &&
          e.target.closest &&
          e.target.closest('button, a, input, select, textarea, .pending-image-cell, .file-chip')
        ) {
          return;
        }
        drop.handlePick();
      }
    : undefined;

  return (
    <div
      data-testid={testId}
      role={pickOnClick ? 'button' : undefined}
      tabIndex={pickOnClick ? 0 : undefined}
      onClick={handleZoneClick}
      onKeyDown={
        pickOnClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                drop.handlePick();
              }
            }
          : undefined
      }
      onDrop={drop.handleDrop}
      onDragOver={drop.handleDragOver}
      onDragLeave={drop.handleDragLeave}
      className={classes}
    >
      {children != null ? children : (isRegion ? <span className="pf-region-empty">{label}</span> : label)}
    </div>
  );
}

export { IMAGE_EXTS, DOCUMENT_EXTS };
