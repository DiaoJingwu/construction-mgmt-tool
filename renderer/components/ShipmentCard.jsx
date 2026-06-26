import React, { useState, useEffect } from 'react';

function formatDeviceLine(items, maxShow = 3) {
  if (!items || items.length === 0) return '暂无明细';
  const shown = items.slice(0, maxShow);
  const text = shown.map(it => `${it.name} ×${it.quantity}`).join('、');
  if (items.length > maxShow) {
    return `${text} ...等${items.length}项`;
  }
  return text;
}

export default function ShipmentCard({ shipment, summary, items, imageAttachments, onClick, onExportRequisition, onImageClick }) {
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
      className="card"
      style={{ cursor: 'pointer', marginBottom: 8 }}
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
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>
            <span>📦</span>
            <span style={{ marginRight: 12, marginLeft: 6 }}>{shipment.record_date}</span>
            {shipment.doc_no && (
              <span style={{ color: '#888', fontWeight: 400 }}>{shipment.doc_no}</span>
            )}
          </div>
          <div style={{ fontSize: 12, color: '#666' }}>
            {items ? formatDeviceLine(items) : `${summary.itemCount} 项 · 共 ${summary.totalQty} 件`}
          </div>
        </div>
        <div>
          {confirmed ? (
            <span className="tag tag-green">已确认</span>
          ) : (
            <span className="tag tag-yellow">待确认</span>
          )}
        </div>
      </div>

      {/* Image thumbnails */}
      {images.length > 0 && (
        <div
          style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid #eee', display: 'flex', alignItems: 'center', gap: 6 }}
          onClick={e => e.stopPropagation()}
          onKeyDown={e => e.stopPropagation()}
        >
          {images.slice(0, 4).map((img, idx) => (
            <div
              key={img.id}
              style={{
                width: 56, height: 56, borderRadius: 4, overflow: 'hidden',
                background: '#f0f0f0', cursor: 'pointer', flexShrink: 0,
              }}
              onClick={(e) => { e.stopPropagation(); onImageClick?.(images, idx); }}
            >
              {thumbnails[img.id] ? (
                <img src={thumbnails[img.id]} alt={img.original_name}
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : thumbLoadError[img.id] ? (
                <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18, color: '#999' }}>
                  🖼
                </div>
              ) : (
                <div style={{ width: '100%', height: '100%', background: '#e8e8e8' }} />
              )}
            </div>
          ))}
          {images.length > 4 && (
            <div
              style={{
                width: 56, height: 56, borderRadius: 4, background: 'rgba(0,0,0,0.6)',
                color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 14, fontWeight: 600, cursor: 'pointer', flexShrink: 0,
              }}
              onClick={(e) => { e.stopPropagation(); onImageClick?.(images, 4); }}
            >
              +{images.length - 4}
            </div>
          )}
        </div>
      )}

      <div
        style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid #eee' }}
        onClick={e => e.stopPropagation()}
        onKeyDown={e => e.stopPropagation()}
      >
        <button
          className="btn btn-sm"
          onClick={(e) => { e.stopPropagation(); onExportRequisition?.(shipment.id); }}
        >
          📋 请购单
        </button>
      </div>
    </div>
  );
}
