/**
 * PendingImageGrid —— 弹窗内的图片缩略图网格
 *
 * 为什么单独一个组件：发货 / 安装 / 外协三个模块的新增与编辑弹窗都要
 * 「拖进来就能看见图」——之前是「一行文件名」的条状形式，看不出选了什么。
 * 这里统一成方块缩略图：
 *   · 缩略图本体显示图片（data URL 走 useImageDataUrl + 共享 LRU 缓存）；
 *   · 右上角一个小叉，点一下立即把这张图从表单里移除（**不做二次确认**）；
 *   · 点缩略图本体打开大图预览（ImageViewer）；
 *   · 网格排布（auto-fill），尺寸统一，窄容器里换行而不是出横向滚动条。
 *
 * 图片读的是 data/files 下的**相对路径**（file:readFile 由主进程解析），
 * 渲染层不能自己拼 file:/// —— 见 AttachmentImage.jsx 的说明。
 */

import React from 'react';
import { IconClose } from './Icons';
import useImageDataUrl from '../hooks/useImageDataUrl';

/**
 * @param {Array<{filePath: string, name: string}>} images 待展示的图片
 * @param {(index: number) => void} onRemove  点右上角小叉：把第 index 张移出表单
 * @param {(images: Array, index: number) => void} onPreview  点缩略图本体：打开大图预览
 * @param {boolean} readOnly  只读模式：不画右上角那个「移除」小叉
 *        （外协弹窗的「现场图片」来自关联记录，不能在表单里删）
 */
export default function PendingImageGrid({ images = [], onRemove, onPreview, readOnly = false }) {
  if (!images || images.length === 0) return null;

  return (
    <div className="pending-image-grid">
      {images.map((img, idx) => (
        <PendingImageCell
          key={img.filePath + idx}
          img={img}
          idx={idx}
          images={images}
          onRemove={onRemove}
          onPreview={onPreview}
          readOnly={readOnly}
        />
      ))}
    </div>
  );
}

/** 单个缩略图方块：图 + 右上角小叉。 */
function PendingImageCell({ img, idx, images, onRemove, onPreview, readOnly }) {
  const { url, failed } = useImageDataUrl(img.filePath);
  const name = img.name || '图片';

  return (
    <div className="pending-image-cell">
      <button
        type="button"
        className="pending-image-preview"
        title={name}
        aria-label={`预览图片 ${name}`}
        onClick={() => onPreview?.(images, idx)}
      >
        {/* 始终渲染 <img>（src 可能还没读出来）：缩略图本体在图片加载完成前
            就是这张 <img>，alt 是文件名 —— 列表与测试都能稳定定位到它。 */}
        <img src={url || undefined} alt={name} />
        {!url && (
          <span className="pending-image-failed">{failed ? '无图' : '加载中'}</span>
        )}
      </button>
      {!readOnly && (
        <button
          type="button"
          className="pending-image-remove"
          aria-label={`移除图片 ${name}`}
          title={`移除 ${name}`}
          onClick={() => onRemove?.(idx)}
        >
          <IconClose size={12} />
        </button>
      )}
    </div>
  );
}
