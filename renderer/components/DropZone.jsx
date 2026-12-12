import React from 'react';
import useDropImport, { IMAGE_EXTS, DOCUMENT_EXTS } from '../hooks/useDropImport';

/**
 * DropZone —— 四个拖拽区共用的上传区（发货 / 安装 / 外协详情弹窗 + 验收上传弹窗）。
 *
 * 行为（四个区完全一致）：
 *  - 拖入支持的文件 → 主进程一次异步导入（授权 + 复制进 data/files）→ 回调 onFiles
 *  - 拖入不支持的类型 → 可见提示（onError），不静默失败
 *  - 点击 → 系统对话框选文件 → 同样走一次异步导入
 */
export default function DropZone({
  testId,
  label,
  accept = IMAGE_EXTS,
  acceptLabel = '图片文件',
  invalidLabel = '图片文件',
  pickType = 'image',
  onFiles,
  onError,
}) {
  const drop = useDropImport({ accept, acceptLabel, invalidLabel, pickType, onFiles, onError });

  return (
    <div
      data-testid={testId}
      role="button"
      tabIndex={0}
      onClick={drop.handlePick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          drop.handlePick();
        }
      }}
      onDrop={drop.handleDrop}
      onDragOver={drop.handleDragOver}
      onDragLeave={drop.handleDragLeave}
      className={`drop-zone${drop.isDragOver ? ' is-over' : ''}`}
    >
      {label}
    </div>
  );
}

export { IMAGE_EXTS, DOCUMENT_EXTS };
