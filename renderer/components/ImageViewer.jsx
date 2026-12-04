import React, { useState, useEffect, useCallback, useRef } from 'react';
import { IconChevronLeft, IconChevronRight } from './Icons';

const PRELOAD_ADJACENT = 1; // preload this many images ahead/behind

export default function ImageViewer({ images, startIndex = 0, visible, onClose }) {
  const [currentIndex, setCurrentIndex] = useState(startIndex);
  const [cache, setCache] = useState({});       // { [path]: dataUrl }
  const [errors, setErrors] = useState({});      // { [path]: true }
  const [loading, setLoading] = useState(false);
  const preloadRef = useRef(new Set());

  // Reset index when viewer opens with new images
  useEffect(() => {
    if (visible) {
      const idx = Math.max(0, Math.min(startIndex, images.length - 1));
      setCurrentIndex(idx);
      setErrors({});
      setLoading(false);
    }
  }, [visible, images, startIndex]);

  const loadImage = useCallback(async (path) => {
    if (cache[path] || errors[path]) return;
    try {
      const result = await window.api.file.readFile(path);
      if (result && result.data) {
        const ext = (result.ext || '.jpg').replace('.', '');
        setCache(prev => ({ ...prev, [path]: `data:image/${ext};base64,${result.data}` }));
      } else {
        setErrors(prev => ({ ...prev, [path]: true }));
      }
    } catch {
      setErrors(prev => ({ ...prev, [path]: true }));
    }
  }, [cache, errors]);

  // Load current image
  useEffect(() => {
    if (!visible || !images.length) return;
    const path = images[currentIndex]?.path;
    if (!path) return;

    if (cache[path]) {
      setLoading(false);
      return;
    }
    if (errors[path]) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    loadImage(path).then(() => {
      if (!cancelled) setLoading(false);
    });

    return () => { cancelled = true; };
  }, [visible, currentIndex, images, cache, errors, loadImage]);

  // Preload adjacent images
  useEffect(() => {
    if (!visible || images.length <= 1) return;
    const toLoad = [];
    for (let i = -PRELOAD_ADJACENT; i <= PRELOAD_ADJACENT; i++) {
      if (i === 0) continue;
      const idx = currentIndex + i;
      if (idx >= 0 && idx < images.length) {
        const path = images[idx]?.path;
        if (path && !cache[path] && !errors[path] && !preloadRef.current.has(path)) {
          preloadRef.current.add(path);
          toLoad.push(path);
        }
      }
    }
    toLoad.forEach(path => loadImage(path));
  }, [visible, currentIndex, images, cache, errors, loadImage]);

  // Keyboard navigation
  useEffect(() => {
    if (!visible) return;
    const handleKey = (e) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft') {
        setCurrentIndex(prev => Math.max(0, prev - 1));
      } else if (e.key === 'ArrowRight') {
        setCurrentIndex(prev => Math.min(images.length - 1, prev + 1));
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [visible, images.length, onClose]);

  if (!visible || !images.length) return null;

  const currentPath = images[currentIndex]?.path;
  const imageUrl = currentPath ? cache[currentPath] : null;
  const hasError = currentPath ? errors[currentPath] : false;
  const hasMultiple = images.length > 1;

  const goPrev = () => setCurrentIndex(prev => Math.max(0, prev - 1));
  const goNext = () => setCurrentIndex(prev => Math.min(images.length - 1, prev + 1));

  return (
    <div className="image-viewer-overlay" onClick={onClose}>
      <button
        className="image-viewer-close"
        onClick={onClose}
        aria-label="关闭"
      >✕</button>

      {hasMultiple && (
        <div className="image-viewer-counter">
          {currentIndex + 1} / {images.length}
        </div>
      )}

      {hasMultiple && (
        <button
          className="image-viewer-nav image-viewer-nav-prev"
          onClick={(e) => { e.stopPropagation(); goPrev(); }}
          disabled={currentIndex === 0}
          aria-label="上一张"
        ><IconChevronLeft size={22} /></button>
      )}

      {hasMultiple && (
        <button
          className="image-viewer-nav image-viewer-nav-next"
          onClick={(e) => { e.stopPropagation(); goNext(); }}
          disabled={currentIndex === images.length - 1}
          aria-label="下一张"
        ><IconChevronRight size={22} /></button>
      )}

      <div className="image-viewer-stage" onClick={e => e.stopPropagation()}>
        {loading && !imageUrl && !hasError ? (
          <div className="image-viewer-loader">加载中...</div>
        ) : hasError ? (
          <div className="image-viewer-error">
            图片加载失败
            {images[currentIndex]?.name && (
              <div className="image-viewer-error-detail">{images[currentIndex].name}</div>
            )}
          </div>
        ) : imageUrl ? (
          <img
            className="image-viewer-img"
            src={imageUrl}
            alt={images[currentIndex]?.name || ''}
            draggable={false}
          />
        ) : null}
      </div>
    </div>
  );
}
