import React from 'react';
import { IconPaperclip } from './Icons';
import Modal from './ui/Modal';
import Button from './ui/Button';

/**
 * AttachmentViewerModal — 只读查看验收上传单的附件
 *
 * 只提供「查看」（用系统默认程序打开），不提供上传 / 删除 / 重命名。
 * 关闭入口只有头部 ✕。
 */
export default function AttachmentViewerModal({ uploadDate, attachments, onClose }) {
  const list = attachments || [];

  return (
    <Modal
      title={`验收单附件${uploadDate ? ` · ${uploadDate}` : ''}`}
      size="md"
      onClose={onClose}
    >
          {list.length === 0 ? (
            <div className="empty-state"><p>该上传单没有附件</p></div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
              {list.map(a => (
                <div key={a.id} className="file-chip">
                  <span className="icon icon-sm"><IconPaperclip /></span>
                  <span>{a.original_name}</span>
                  <Button size="sm" onClick={() => window.api.shell.openPath(a.file_path)}>
                    查看
                  </Button>
                </div>
              ))}
            </div>
          )}
    </Modal>
  );
}
