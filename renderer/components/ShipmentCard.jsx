import React, { useState, useEffect } from 'react';
import { IconPackage, IconImage, IconTruck } from './Icons';
import Button from './ui/Button';
import Badge from './ui/Badge';

function formatDeviceLine(items, maxShow = 3) {
  if (!items || items.length === 0) return '暂无明细';
  const shown = items.slice(0, maxShow);
  const text = shown.map(it => `${it.name} ×${it.quantity}`).join('、');
  if (items.length > maxShow) {
    return `${text} ...等${items.length}项`;
  }
  return text;
}

export default function ShipmentCard({ shipment, summary, items, imageAttachments, expresses = [], onClick, onExportRequisition, onImageClick }) {
  const confirmed = !!shipment.customer_confirmed;
  const images = imageAttachments || [];

  // Load card-level thumbnails (first 4 images)
  const [thumbnails, setThumbnails] = useState({});
  const [thumbLoadError, setThumbLoadError] = useState({});

  useEffect(() => {
    let cancelled = false;
    const toLoad = images.slice(0, 4);

    async function load() {
      const results = {};
      const errors = {};
      for (const img of toLoad) {
        try {
          const result = await window.api.file.readFile(img.file_path);
          if (!cancelled) {
            if (result && result.data) {
              const ext = (result.ext || '.jpg').replace('.', '');
              results[img.id] = `data:image/${ext};base64,${result.data}`;
            } else {
              errors[img.id] = true;
            }
          }
        } catch {
          if (!cancelled) errors[img.id] = true;
        }
      }
      if (!cancelled) {
        setThumbnails(results);
        setThumbLoadError(errors);
      }
    }

    if (toLoad.length > 0) load();
    return () => { cancelled = true; };
  }, [images.slice(0, 4).map(a => a.id).join(',')]);

  return (
    <div
      className="card record-card"
      onClick={() => onClick(shipment.id)}
      role="button"
      tabIndex={0}
      onKeyDown={e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick(shipment.id);
        }
      }}
    >
      <div className="record-card-head">
        <div className="record-card-main">
          <div className="record-card-title">
            <span className="icon icon-md"><IconPackage /></span>
            <span className="record-card-date">{shipment.record_date}</span>
            {shipment.doc_no && (
              <span className="record-card-ref">{shipment.doc_no}</span>
            )}
          </div>
          <div className="record-card-sub">
            {items ? formatDeviceLine(items) : `${summary.itemCount} 项 · 共 ${summary.totalQty} 件`}
          </div>
          {expresses.length > 0 ? (
            <div className="card-express-line">
              <span className="icon icon-sm"><IconTruck /></span>
              {expresses.length} 个运单 · {expresses.map(e => e.express_no).join(' / ')}
            </div>
          ) : (
            <div className="card-express-line cell-muted">未回填快递单号</div>
          )}
        </div>
        <div>
          {confirmed ? (
            <Badge variant="green" label="已确认" />
          ) : (
            <Badge variant="yellow" label="待确认" />
          )}
        </div>
      </div>

      {/* Image thumbnails */}
      {images.length > 0 && (
        <div
          className="card-thumbs"
          onClick={e => e.stopPropagation()}
          onKeyDown={e => e.stopPropagation()}
        >
          {images.slice(0, 4).map((img, idx) => (
            <div
              key={img.id}
              className="thumb"
              role="button"
              tabIndex={0}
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
              {thumbnails[img.id] ? (
                <img src={thumbnails[img.id]} alt={img.original_name} />
              ) : thumbLoadError[img.id] ? (
                <div className="thumb-fallback">
                  <span className="icon icon-lg"><IconImage /></span>
                </div>
              ) : (
                <div className="thumb-skeleton" />
              )}
            </div>
          ))}
          {images.length > 4 && (
            <div
              className="thumb-more"
              role="button"
              tabIndex={0}
              aria-label={`查看全部 ${images.length} 张图片`}
              onClick={(e) => { e.stopPropagation(); onImageClick?.(images, 4); }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  onImageClick?.(images, 4);
                }
              }}
            >
              +{images.length - 4}
            </div>
          )}
        </div>
      )}

      <div
        className="record-card-footer"
        onClick={e => e.stopPropagation()}
        onKeyDown={e => e.stopPropagation()}
      >
        <Button
          size="sm"
          label="📋 请购单"
          onClick={(e) => { e.stopPropagation(); onExportRequisition?.(shipment.id); }}
        >
          📋 请购单
        </Button>      </div>
    </div>
  );
}
