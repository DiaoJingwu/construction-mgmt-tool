import { useEffect, useState } from 'react';
import { getCachedImage, cacheImage } from '../utils/imageCache';

/**
 * useImageDataUrl —— 按附件相对路径取图片 data URL（带共享 LRU 缓存）。
 *
 * 读取走异步 IPC（file:readFile 已是 fs.promises），命中缓存则不再读盘；
 * 缓存有上限，超出自动淘汰，避免大图把渲染进程内存吃穿。
 */
export default function useImageDataUrl(filePath) {
  const [state, setState] = useState(() => ({
    path: filePath,
    url: filePath ? getCachedImage(filePath) : null,
    failed: !filePath,
  }));

  useEffect(() => {
    if (!filePath) {
      setState({ path: filePath, url: null, failed: true });
      return undefined;
    }
    const hit = getCachedImage(filePath);
    if (hit) {
      setState({ path: filePath, url: hit, failed: false });
      return undefined;
    }
    let cancelled = false;
    setState({ path: filePath, url: null, failed: false });
    (async () => {
      try {
        const result = await window.api.file.readFile(filePath);
        if (cancelled) return;
        if (result && result.data) {
          const ext = (result.ext || '.jpg').replace('.', '');
          const url = cacheImage(filePath, `data:image/${ext};base64,${result.data}`);
          setState({ path: filePath, url: url || null, failed: false });
        } else {
          setState({ path: filePath, url: null, failed: true });
        }
      } catch {
        if (!cancelled) setState({ path: filePath, url: null, failed: true });
      }
    })();
    return () => { cancelled = true; };
  }, [filePath]);

  if (state.path !== filePath) return { url: null, failed: false };
  return { url: state.url, failed: state.failed };
}
