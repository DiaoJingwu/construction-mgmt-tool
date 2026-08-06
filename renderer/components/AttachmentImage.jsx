import React, { useState, useEffect } from 'react';

/**
 * Renders an attachment image by loading it through the IPC bridge as a base64
 * data URL.
 *
 * Do NOT use a raw `file:///` src for attachments: `attachments.file_path` is
 * stored RELATIVE (`files/<uuid>.<ext>`) so it is portable across machines, and
 * only the main process knows the data directory it resolves against.
 * `window.api.file.readFile` does that resolution via `paths.resolveAttachmentPath`.
 */
export default function AttachmentImage({ filePath, alt, style, onClick, placeholderStyle }) {
  const [src, setSrc] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setSrc(null);
    setFailed(false);

    if (!filePath) {
      setFailed(true);
      return undefined;
    }

    (async () => {
      try {
        const result = await window.api.file.readFile(filePath);
        if (cancelled) return;
        if (result && result.data) {
          const ext = (result.ext || '.jpg').replace('.', '');
          setSrc(`data:image/${ext};base64,${result.data}`);
        } else {
          setFailed(true);
        }
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();

    return () => { cancelled = true; };
  }, [filePath]);

  if (src) {
    return <img src={src} alt={alt} style={style} onClick={onClick} />;
  }

  return (
    <div
      title={failed ? `图片文件缺失: ${alt || filePath}` : alt}
      onClick={onClick}
      style={{
        ...style,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#f5f5f5',
        color: '#999',
        fontSize: 18,
        ...placeholderStyle,
      }}
    >
      {failed ? '🖼' : ''}
    </div>
  );
}
