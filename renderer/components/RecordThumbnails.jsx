/**
 * RecordThumbnails —— 表格行内的图片缩略图
 *
 * 列表里图片照常显示，点击进入大图预览（ImageViewer）。
 * 缩略图按 data URL 读入（附件存的是相对路径，只有主进程知道 data 目录在哪）。
 *
 * ⚠️ 每张缩略图走共享 LRU 缓存（utils/imageCache.js）：命中不再读盘，
 *    缓存条目数 / 总体积有上限，超出淘汰最旧的 —— 列表长时不会把内存吃穿。
 */

import React from 'react';
import { IconImage } from './Icons';
import useImageDataUrl from '../hooks/useImageDataUrl';

/**
 * @param {Array<{id: number, file_path: string, original_name: string}>} images
 * @param {(images: Array, startIndex: number) => void} onImageClick
 * @param {number} max 行内最多显示几张缩略图，其余折成「+N」
 */
export default function RecordThumbnails({ images = [], onImageClick, max = 3 }) {
  const shown = images.slice(0, max);

  if (!images.length) {
    return <span className="cell-muted">—</span>;
  }

  return (
    <div className="record-thumbs">
      {shown.map((img, idx) => (
        <Thumb
          key={img.id}
          img={img}
          images={images}
          idx={idx}
          onImageClick={onImageClick}
        />
      ))}
      {images.length > max && (
        <div
          className="record-thumb record-thumb-more"
          role="button"
          tabIndex={0}
          aria-label={`查看全部 ${images.length} 张图片`}
          onClick={(e) => { e.stopPropagation(); onImageClick?.(images, max); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              onImageClick?.(images, max);
            }
          }}
        >
          +{images.length - max}
        </div>
      )}
    </div>
  );
}

/** 单张缩略图：读取走异步 IPC + 共享缓存。 */
function Thumb({ img, images, idx, onImageClick }) {
  const { url, failed } = useImageDataUrl(img.file_path);

  return (
    <div
      className="record-thumb"
      role="button"
      tabIndex={0}
      title={img.original_name || '查看图片'}
      aria-label={`查看图片 ${img.original_name || ''}`}
      onClick={(e) => { e.stopPropagation(); onImageClick?.(images, idx); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          onImageClick?.(images, idx);
        }
      }}
    >
      {url ? (
        <img src={url} alt={img.original_name} />
      ) : failed ? (
        <span className="icon icon-sm"><IconImage /></span>
      ) : (
        <span className="record-thumb-skeleton" />
      )}
    </div>
  );
}
