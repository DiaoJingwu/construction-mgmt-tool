/**
 * RecordThumbnails —— 表格行内的图片缩略图
 *
 * 列表里图片照常显示，点击进入大图预览（ImageViewer）。
 * 缩略图按 data URL 读入（附件存的是相对路径，只有主进程知道 data 目录在哪）。
 */

import React, { useEffect, useState } from 'react';
import { IconImage } from './Icons';

/**
 * @param {Array<{id: number, file_path: string, original_name: string}>} images
 * @param {(images: Array, startIndex: number) => void} onImageClick
 * @param {number} max 行内最多显示几张缩略图，其余折成「+N」
 */
export default function RecordThumbnails({ images = [], onImageClick, max = 3 }) {
  const [thumbs, setThumbs] = useState({});
  const [failed, setFailed] = useState({});
  const shown = images.slice(0, max);
  const loadKey = shown.map(a => a.id).join(',');

  useEffect(() => {
    let cancelled = false;
    const results = {};
    const errors = {};

    async function load() {
      for (const img of shown) {
        try {
          const result = await window.api.file.readFile(img.file_path);
          if (cancelled) return;
          if (result && result.data) {
            const ext = (result.ext || '.jpg').replace('.', '');
            results[img.id] = `data:image/${ext};base64,${result.data}`;
          } else {
            errors[img.id] = true;
          }
        } catch {
          if (!cancelled) errors[img.id] = true;
        }
      }
      if (!cancelled) {
        setThumbs(results);
        setFailed(errors);
      }
    }

    if (shown.length > 0) load();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadKey]);

  if (!images.length) {
    return <span className="cell-muted">—</span>;
  }

  return (
    <div className="record-thumbs">
      {shown.map((img, idx) => (
        <div
          key={img.id}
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
          {thumbs[img.id] ? (
            <img src={thumbs[img.id]} alt={img.original_name} />
          ) : failed[img.id] ? (
            <span className="icon icon-sm"><IconImage /></span>
          ) : (
            <span className="record-thumb-skeleton" />
          )}
        </div>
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
