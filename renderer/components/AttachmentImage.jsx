import React from 'react';
import { IconImage } from './Icons';
import useImageDataUrl from '../hooks/useImageDataUrl';

/**
 * Renders an attachment image by loading it through the IPC bridge as a base64
 * data URL.
 *
 * Do NOT use a raw `file:///` src for attachments: `attachments.file_path` is
 * stored RELATIVE (`files/<uuid>.<ext>`) so it is portable across machines, and
 * only the main process knows the data directory it resolves against.
 * `window.api.file.readFile` does that resolution via `paths.resolveAttachmentPath`.
 *
 * 读取走共享的 LRU 缓存（utils/imageCache.js）：命中不再读盘，超上限自动淘汰，
 * 避免翻大图把渲染进程内存吃穿。
 */
export default function AttachmentImage({ filePath, alt, style, className, onClick, placeholderStyle }) {
  const { url, failed } = useImageDataUrl(filePath);

  if (url) {
    return <img src={url} alt={alt} style={style} className={className} onClick={onClick} />;
  }

  return (
    <div
      title={failed ? `图片文件缺失: ${alt || filePath}` : alt}
      onClick={onClick}
      className={className}
      style={{
        ...style,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#f1f5f9',
        color: '#94a3b8',
        ...placeholderStyle,
      }}
    >
      {failed ? <span className="icon icon-lg"><IconImage /></span> : ''}
    </div>
  );
}
