import React from 'react';
import useDropImport, { IMAGE_EXTS, DOCUMENT_EXTS } from '../hooks/useDropImport';

/**
 * DropZone —— 拖拽上传区（共用实现）
 *
 * 行为（与四个弹窗内的拖拽区完全一致）：
 *  - 拖入支持的文件 → 主进程一次异步导入（授权 + 复制进 data/files）→ 回调 onFiles
 *  - 拖入不支持的类型 → 可见提示（onError），不静默失败
 *  - 点击 → 系统对话框选文件 → 同样走一次异步导入
 *
 * 两种形态（variant）：
 *  - 'zone'（默认）：弹窗里的虚线框拖拽区，点一下即选文件。
 *  - 'region'：**整块区域**就是拖拽区（列表 / 卡片视图的容器），
 *    pickOnClick={false} 关掉「点击选文件」——列表里点行是「查看文件」，
 *    不能被「点一下弹文件选择框」抢走。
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
}) {
  const drop = useDropImport({ accept, acceptLabel, invalidLabel, pickType, onFiles, onError });

  // 拖拽悬停状态回传给外层（列表区高亮提示用）
  React.useEffect(() => {
    if (onDragStateChange) onDragStateChange(drop.isDragOver);
  }, [drop.isDragOver, onDragStateChange]);

  const isRegion = variant === 'region';
  const classes = [
    'drop-zone',
    isRegion ? 'drop-region' : '',
    drop.isDragOver ? 'is-over' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      data-testid={testId}
      role={pickOnClick ? 'button' : undefined}
      tabIndex={pickOnClick ? 0 : undefined}
      onClick={pickOnClick ? drop.handlePick : undefined}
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
      {children != null ? children : label}
    </div>
  );
}

export { IMAGE_EXTS, DOCUMENT_EXTS };
