/**
 * word-export-utils.js
 *
 * Shared utilities for embedding images into exported Word documents.
 * Used by both 到货确认单 (generateConfirmation) and 项目验收单 (generateAcceptance).
 *
 * Strategy: raw OOXML manipulation via adm-zip — no external docx library needed.
 */

const fs = require('fs');
const path = require('path');
const { query } = require('./database');
const { resolveAttachmentPath } = require('./paths');

// ---------------------------------------------------------------------------
// Image dimension detection from binary file headers
// ---------------------------------------------------------------------------

/**
 * Read pixel dimensions from a local image file.
 * Supports PNG, JPEG, GIF, and WebP.
 * Returns { width: number, height: number } or null on failure.
 */
function getImageDimensions(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    const header = Buffer.alloc(32);
    fs.readSync(fd, header, 0, 32, 0);
    fs.closeSync(fd);

    // PNG: bytes 0-7 = \x89PNG\r\n\x1a\n, bytes 16-19 = width BE, 20-23 = height BE
    if (
      header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47
    ) {
      const w = header.readUInt32BE(16);
      const h = header.readUInt32BE(20);
      return { width: w, height: h };
    }

    // JPEG: bytes 0-1 = 0xFF 0xD8, scan for SOF markers (0xC0-0xC3)
    if (header[0] === 0xff && header[1] === 0xd8) {
      // Read more of the file to find the SOF marker
      const buf = Buffer.alloc(65536);
      const fd2 = fs.openSync(filePath, 'r');
      const bytesRead = fs.readSync(fd2, buf, 0, 65536, 0);
      fs.closeSync(fd2);

      let pos = 2;
      while (pos < bytesRead - 9) {
        if (buf[pos] !== 0xff) { pos++; continue; }
        const marker = buf[pos + 1];
        if (marker >= 0xc0 && marker <= 0xc3) {
          const h = buf.readUInt16BE(pos + 5);
          const w = buf.readUInt16BE(pos + 7);
          return { width: w, height: h };
        }
        // Skip this segment: length is at pos+2 (big-endian, includes the 2 length bytes)
        const segLen = buf.readUInt16BE(pos + 2);
        pos += 2 + segLen;
      }
      return null;
    }

    // GIF: bytes 0-2 = "GIF", bytes 6-7 = width LE, 8-9 = height LE
    if (header[0] === 0x47 && header[1] === 0x49 && header[2] === 0x46) {
      const w = header.readUInt16LE(6);
      const h = header.readUInt16LE(8);
      return { width: w, height: h };
    }

    // WebP: bytes 0-3 = "RIFF", bytes 8-11 = "WEBP"
    if (
      header[0] === 0x52 && header[1] === 0x49 && header[2] === 0x46 && header[3] === 0x46 &&
      header[8] === 0x57 && header[9] === 0x45 && header[10] === 0x42 && header[11] === 0x50
    ) {
      // VP8 (lossy): bytes 12-15 = "VP8 ", width at bytes 26-27 (LE, & 0x3FFF)
      if (header[12] === 0x56 && header[13] === 0x50 && header[14] === 0x38 && header[15] === 0x20) {
        const buf = Buffer.alloc(32);
        const fd2 = fs.openSync(filePath, 'r');
        fs.readSync(fd2, buf, 0, 32, 0);
        fs.closeSync(fd2);
        const w = buf.readUInt16LE(26) & 0x3fff;
        const h = buf.readUInt16LE(28) & 0x3fff;
        return { width: w || 1, height: h || 1 };
      }
      // VP8L (lossless): bytes 12-15 = "VP8L", bits at bytes 21-24
      if (header[12] === 0x56 && header[13] === 0x50 && header[14] === 0x38 && header[15] === 0x4c) {
        const buf = Buffer.alloc(32);
        const fd2 = fs.openSync(filePath, 'r');
        fs.readSync(fd2, buf, 0, 32, 0);
        fs.closeSync(fd2);
        const bits = buf.readUInt32LE(21);
        const w = (bits & 0x3fff) + 1;
        const h = ((bits >> 14) & 0x3fff) + 1;
        return { width: w, height: h };
      }
      // VP8X (extended): width+1 at bytes 24-26 (3 bytes LE), height+1 at bytes 27-29
      if (header[12] === 0x56 && header[13] === 0x50 && header[14] === 0x38 && header[15] === 0x58) {
        const buf = Buffer.alloc(32);
        const fd2 = fs.openSync(filePath, 'r');
        fs.readSync(fd2, buf, 0, 32, 0);
        fs.closeSync(fd2);
        const w = (buf[24] | (buf[25] << 8) | (buf[26] << 16)) + 1;
        const h = (buf[27] | (buf[28] << 8) | (buf[29] << 16)) + 1;
        return { width: w, height: h };
      }
      return null;
    }

    return null;
  } catch (_e) {
    return null;
  }
}

// ---------------------------------------------------------------------------
// EMU conversion & display sizing
// ---------------------------------------------------------------------------

/** Convert pixels to EMU (English Metric Units) at 96 DPI. */
function emuFromPixel(px) {
  return Math.round(px * 9525);
}

/** Max display width in EMU (~5.7 inches, fits A4 with 1.8cm margins). */
const MAX_WIDTH_EMU = 5500000;

/**
 * Calculate display size in EMU, capping width and scaling height proportionally.
 */
function calcDisplaySize(imgW, imgH) {
  if (!imgW || !imgH || imgW <= 0 || imgH <= 0) {
    // Fallback: 3 inches wide at 4:3 ratio
    return { width: emuFromPixel(288), height: emuFromPixel(216) };
  }
  let w = emuFromPixel(imgW);
  let h = emuFromPixel(imgH);
  if (w > MAX_WIDTH_EMU) {
    const ratio = MAX_WIDTH_EMU / w;
    w = MAX_WIDTH_EMU;
    h = Math.round(h * ratio);
  }
  // Sanity floor
  if (w < 1) w = emuFromPixel(100);
  if (h < 1) h = emuFromPixel(75);
  return { width: w, height: h };
}

// ---------------------------------------------------------------------------
// Table-layout constants for image appendix
// ---------------------------------------------------------------------------

/** Number of image columns in the appendix grid table. */
const APPENDIX_COLS = 3;

/** Fixed image display size in EMU: 4.8cm × 4.8cm (48mm × 36,000 EMU/mm). */
const FIXED_IMAGE_SIZE_EMU = 1728000;

/** Inline distance (padding) on left/right of each image in EMU. */
const INLINE_DIST = 114300;

/**
 * All appendix images use a fixed square size — 4.8cm × 4.8cm.
 * Parameters are accepted for API compatibility but ignored.
 */
function calcCellImageSize(_imgW, _imgH) {
  return { width: FIXED_IMAGE_SIZE_EMU, height: FIXED_IMAGE_SIZE_EMU };
}

// ---------------------------------------------------------------------------
// OOXML XML builders
// ---------------------------------------------------------------------------

/**
 * Build a <w:tc> (table cell) containing an inline image.
 */
function buildImageTableCellXml(rId, emuW, emuH, drawingId, imageName) {
  const escapedName = escapeXml(String(imageName));
  return (
    `<w:tc>` +
    `<w:tcPr><w:tcW w:w="2952" w:type="dxa"/></w:tcPr>` +
    `<w:p>` +
    `<w:pPr>` +
    `<w:keepNext w:val="0"/><w:keepLines w:val="0"/>` +
    `<w:widowControl/><w:suppressLineNumbers w:val="0"/>` +
    `<w:jc w:val="left"/>` +
    `<w:rPr>` +
    `<w:rFonts w:ascii="宋体" w:hAnsi="宋体" w:eastAsia="宋体" w:cs="宋体"/>` +
    `<w:kern w:val="0"/><w:sz w:val="24"/><w:szCs w:val="24"/>` +
    `<w:vertAlign w:val="baseline"/>` +
    `<w:lang w:val="en-US" w:eastAsia="zh-CN" w:bidi="ar"/>` +
    `</w:rPr>` +
    `</w:pPr>` +
    `<w:r>` +
    `<w:rPr>` +
    `<w:rFonts w:ascii="宋体" w:hAnsi="宋体" w:eastAsia="宋体" w:cs="宋体"/>` +
    `<w:kern w:val="0"/><w:sz w:val="24"/><w:szCs w:val="24"/>` +
    `<w:vertAlign w:val="baseline"/>` +
    `<w:lang w:val="en-US" w:eastAsia="zh-CN" w:bidi="ar"/>` +
    `</w:rPr>` +
    `<w:drawing>` +
    `<wp:inline distT="0" distB="0" distL="${INLINE_DIST}" distR="${INLINE_DIST}">` +
    `<wp:extent cx="${emuW}" cy="${emuH}"/>` +
    `<wp:effectExtent l="0" t="0" r="9525" b="9525"/>` +
    `<wp:docPr id="${drawingId}" name="${escapedName}" descr="0"/>` +
    `<wp:cNvGraphicFramePr/>` +
    `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
    `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:nvPicPr>` +
    `<pic:cNvPr id="${drawingId}" name="${escapedName}" descr="0"/>` +
    `<pic:cNvPicPr/>` +
    `</pic:nvPicPr>` +
    `<pic:blipFill>` +
    `<a:blip r:embed="${escapeXml(rId)}"/>` +
    `<a:stretch><a:fillRect/></a:stretch>` +
    `</pic:blipFill>` +
    `<pic:spPr>` +
    `<a:xfrm><a:off x="0" y="0"/><a:ext cx="${emuW}" cy="${emuH}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
    `</pic:spPr>` +
    `</pic:pic>` +
    `</a:graphicData>` +
    `</a:graphic>` +
    `</wp:inline>` +
    `</w:drawing>` +
    `</w:r>` +
    `</w:p>` +
    `</w:tc>`
  );
}

/** Build an empty table cell (for padding incomplete rows). */
function buildEmptyTableCellXml() {
  return (
    `<w:tc>` +
    `<w:tcPr><w:tcW w:w="2952" w:type="dxa"/></w:tcPr>` +
    `<w:p>` +
    `<w:pPr>` +
    `<w:keepNext w:val="0"/><w:keepLines w:val="0"/>` +
    `<w:widowControl/><w:suppressLineNumbers w:val="0"/>` +
    `<w:jc w:val="left"/>` +
    `<w:rPr>` +
    `<w:rFonts w:ascii="宋体" w:hAnsi="宋体" w:eastAsia="宋体" w:cs="宋体"/>` +
    `<w:kern w:val="0"/><w:sz w:val="24"/><w:szCs w:val="24"/>` +
    `<w:vertAlign w:val="baseline"/>` +
    `<w:lang w:val="en-US" w:eastAsia="zh-CN" w:bidi="ar"/>` +
    `</w:rPr>` +
    `</w:pPr>` +
    `</w:p>` +
    `</w:tc>`
  );
}

/**
 * Build a 6-column OOXML table for per-record item list.
 *
 * @param {Object[]} items   - Array of item row objects
 * @param {number}   items[].seq    - 序号 (1-based)
 * @param {string}   items[].name   - 设备名称 (with 外:/补: prefix if applicable)
 * @param {string}   items[].spec   - 规格型号
 * @param {string}   items[].unit   - 单位
 * @param {number}   items[].qty    - 数量
 * @param {string}   items[].remark - 备注(位置)
 * @returns {string} OOXML <w:tbl>...</w:tbl> string
 */
function buildItemListTableXml(items) {
  const colWidths = [800, 2200, 2000, 900, 900, 2156];
  const headers = ['序号', '设备名称', '规格型号', '单位', '数量', '备注(位置)'];

  const parts = [];

  // Table open + properties
  parts.push(
    `<w:tbl>` +
    `<w:tblPr>` +
    `<w:tblStyle w:val="6"/>` +
    `<w:tblW w:w="0" w:type="auto"/>` +
    `<w:jc w:val="center"/>` +
    `<w:tblBorders>` +
    `<w:top w:val="single" w:color="auto" w:sz="4" w:space="0"/>` +
    `<w:left w:val="single" w:color="auto" w:sz="4" w:space="0"/>` +
    `<w:bottom w:val="single" w:color="auto" w:sz="4" w:space="0"/>` +
    `<w:right w:val="single" w:color="auto" w:sz="4" w:space="0"/>` +
    `<w:insideH w:val="single" w:color="auto" w:sz="4" w:space="0"/>` +
    `<w:insideV w:val="single" w:color="auto" w:sz="4" w:space="0"/>` +
    `</w:tblBorders>` +
    `<w:tblLayout w:type="fixed"/>` +
    `</w:tblPr>` +
    `<w:tblGrid>` +
    colWidths.map(w => `<w:gridCol w:w="${w}"/>`).join('') +
    `</w:tblGrid>`
  );

  // Header row
  parts.push(`<w:tr>`);
  for (let i = 0; i < headers.length; i++) {
    const align = (i === 1 || i === 2 || i === 5) ? 'left' : 'center';
    parts.push(
      `<w:tc>` +
      `<w:tcPr>` +
      `<w:tcW w:w="${colWidths[i]}" w:type="dxa"/>` +
      `<w:shd w:val="clear" w:color="auto" w:fill="D9D9D9"/>` +
      `<w:vAlign w:val="center"/>` +
      `</w:tcPr>` +
      `<w:p>` +
      `<w:pPr><w:jc w:val="${align}"/></w:pPr>` +
      `<w:r>` +
      `<w:rPr>` +
      `<w:rFonts w:ascii="宋体" w:hAnsi="宋体" w:eastAsia="宋体" w:cs="宋体"/>` +
      `<w:b/>` +
      `<w:sz w:val="20"/>` +
      `</w:rPr>` +
      `<w:t xml:space="preserve">${escapeXml(headers[i])}</w:t>` +
      `</w:r>` +
      `</w:p>` +
      `</w:tc>`
    );
  }
  parts.push(`</w:tr>`);

  // Data rows
  for (const item of items) {
    const vals = [
      String(item.seq),
      item.name,
      item.spec,
      item.unit,
      String(item.qty),
      item.remark,
    ];
    parts.push(`<w:tr>`);
    for (let i = 0; i < vals.length; i++) {
      const align = (i === 1 || i === 2 || i === 5) ? 'left' : 'center';
      parts.push(
        `<w:tc>` +
        `<w:tcPr>` +
        `<w:tcW w:w="${colWidths[i]}" w:type="dxa"/>` +
        `<w:vAlign w:val="center"/>` +
        `</w:tcPr>` +
        `<w:p>` +
        `<w:pPr><w:jc w:val="${align}"/></w:pPr>` +
        `<w:r>` +
        `<w:rPr>` +
        `<w:rFonts w:ascii="宋体" w:hAnsi="宋体" w:eastAsia="宋体" w:cs="宋体"/>` +
        `<w:sz w:val="20"/>` +
        `</w:rPr>` +
        `<w:t xml:space="preserve">${escapeXml(vals[i])}</w:t>` +
        `</w:r>` +
        `</w:p>` +
        `</w:tc>`
      );
    }
    parts.push(`</w:tr>`);
  }

  parts.push(`</w:tbl>`);
  return parts.join('');
}

/**
 * Build the full 3-column appendix image table from collected image entries.
 * Each entry: { rId, size: {width, height}, drawingId, imageName }.
 */
function buildAppendixTableXml(imageEntries) {
  const parts = [];

  // Table start
  parts.push(
    `<w:tbl>` +
    `<w:tblPr>` +
    `<w:tblStyle w:val="6"/>` +
    `<w:tblW w:w="0" w:type="auto"/>` +
    `<w:tblInd w:w="0" w:type="dxa"/>` +
    `<w:tblBorders>` +
    `<w:top w:val="single" w:color="auto" w:sz="4" w:space="0"/>` +
    `<w:left w:val="single" w:color="auto" w:sz="4" w:space="0"/>` +
    `<w:bottom w:val="single" w:color="auto" w:sz="4" w:space="0"/>` +
    `<w:right w:val="single" w:color="auto" w:sz="4" w:space="0"/>` +
    `<w:insideH w:val="single" w:color="auto" w:sz="4" w:space="0"/>` +
    `<w:insideV w:val="single" w:color="auto" w:sz="4" w:space="0"/>` +
    `</w:tblBorders>` +
    `<w:tblLayout w:type="fixed"/>` +
    `<w:tblCellMar>` +
    `<w:top w:w="0" w:type="dxa"/>` +
    `<w:left w:w="108" w:type="dxa"/>` +
    `<w:bottom w:w="0" w:type="dxa"/>` +
    `<w:right w:w="108" w:type="dxa"/>` +
    `</w:tblCellMar>` +
    `</w:tblPr>` +
    `<w:tblGrid>` +
    `<w:gridCol w:w="2952"/>` +
    `<w:gridCol w:w="2952"/>` +
    `<w:gridCol w:w="2952"/>` +
    `</w:tblGrid>`
  );

  // Build rows — up to APPENDIX_COLS images per row
  const tblBordersEx =
    `<w:tblPrEx>` +
    `<w:tblBorders>` +
    `<w:top w:val="single" w:color="auto" w:sz="4" w:space="0"/>` +
    `<w:left w:val="single" w:color="auto" w:sz="4" w:space="0"/>` +
    `<w:bottom w:val="single" w:color="auto" w:sz="4" w:space="0"/>` +
    `<w:right w:val="single" w:color="auto" w:sz="4" w:space="0"/>` +
    `<w:insideH w:val="single" w:color="auto" w:sz="4" w:space="0"/>` +
    `<w:insideV w:val="single" w:color="auto" w:sz="4" w:space="0"/>` +
    `</w:tblBorders>` +
    `<w:tblCellMar>` +
    `<w:top w:w="0" w:type="dxa"/>` +
    `<w:left w:w="108" w:type="dxa"/>` +
    `<w:bottom w:w="0" w:type="dxa"/>` +
    `<w:right w:w="108" w:type="dxa"/>` +
    `</w:tblCellMar>` +
    `</w:tblPrEx>`;

  for (let i = 0; i < imageEntries.length; i += APPENDIX_COLS) {
    parts.push(`<w:tr>${tblBordersEx}`);
    for (let j = 0; j < APPENDIX_COLS; j++) {
      const entry = imageEntries[i + j];
      if (entry) {
        parts.push(buildImageTableCellXml(entry.rId, entry.size.width, entry.size.height, entry.drawingId, entry.imageName));
      } else {
        parts.push(buildEmptyTableCellXml());
      }
    }
    parts.push(`</w:tr>`);
  }

  parts.push(`</w:tbl>`);
  return parts.join('');
}

/**
 * Build a section heading paragraph for a record group.
 */
function buildSectionHeadingXml(headingText) {
  return (
    `<w:p>` +
    `<w:pPr><w:spacing w:before="200" w:after="100"/></w:pPr>` +
    `<w:r>` +
    `<w:rPr>` +
    `<w:rFonts w:ascii="黑体" w:hAnsi="黑体" w:eastAsia="黑体"/>` +
    `<w:b/>` +
    `<w:sz w:val="24"/>` +
    `</w:rPr>` +
    `<w:t xml:space="preserve">${escapeXml(headingText)}</w:t>` +
    `</w:r>` +
    `</w:p>`
  );
}

// ---------------------------------------------------------------------------
// ID management helpers
// ---------------------------------------------------------------------------

/** Extract the maximum numeric rId from document.xml.rels XML. */
function getMaxRId(relsXml) {
  const re = /Id="rId(\d+)"/g;
  let max = 0;
  let m;
  while ((m = re.exec(relsXml)) !== null) {
    const n = parseInt(m[1], 10);
    if (n > max) max = n;
  }
  return max;
}

/** Extract the maximum drawing ID from docPr / cNvPr elements in document.xml. */
function getMaxDrawingId(docXml) {
  const re = /(?:wp:docPr|pic:cNvPr)\s+id="(\d+)"/g;
  let max = 0;
  let m;
  while ((m = re.exec(docXml)) !== null) {
    const n = parseInt(m[1], 10);
    if (n > max) max = n;
  }
  return max;
}

// ---------------------------------------------------------------------------
// XML escaping (duplicated here to avoid circular dependency with ipc-handlers)
// ---------------------------------------------------------------------------

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Get display name for a contract item, applying 外:/补: prefix based on is_supplement marker.
 * Duplicated from ipc-handlers.js to avoid circular dependency.
 */
function getItemDisplayName(item) {
  if (item.is_supplement === 1) return '外:' + item.name;
  if (item.is_supplement === 2) return '补:' + item.name;
  return item.name;
}

// ---------------------------------------------------------------------------
// Content type mapping
// ---------------------------------------------------------------------------

const EXT_TO_MIME = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  tiff: 'image/tiff',
  tif: 'image/tiff',
};

// ---------------------------------------------------------------------------
// Main export: buildImageAppendix
// ---------------------------------------------------------------------------

/**
 * Query attachments for the selected records and build everything needed to
 * inject an appendix into the Word document (images + per-record item lists).
 *
 * Layout:
 *   1. Section-break paragraph  — embeds original <w:sectPr> to paginate
 *   2. "附件：现场照片" title   — left-aligned, bold, 黑体 28pt
 *   3. Per-record heading       — "发货记录 (date)" or "安装记录 (date)"
 *   4. 3-column image grid      — <w:tbl> with bordered cells (if images exist)
 *   5. 6-column item list table — <w:tbl> with bordered cells (if items exist)
 *   6. Clean closing <w:sectPr> — page size / margins only, no header/footer refs
 *
 * @param {Object}  opts
 * @param {string}  opts.sourceType    - 'shipment' or 'installation'
 * @param {number[]} opts.sourceIds    - selected shipment / installation IDs
 * @param {Object}  opts.zip           - AdmZip instance of the template
 * @param {string}  opts.xml           - current word/document.xml content
 * @param {Object}  [opts.perRecordItems] - { [recordId]: [{seq, name, spec, unit, qty, remark}, ...] }
 * @returns {Object|null} null if no images AND no items, otherwise:
 *   { modifiedDocXml, modifiedRelsXml, needsContentTypeUpdate, modifiedContentTypesXml, imageFiles }
 */
function buildImageAppendix({ sourceType, sourceIds, zip, xml, perRecordItems }) {
  // 1. Query attachments
  const tableName = sourceType === 'shipment' ? 'shipments' : 'installations';
  const recordLabel = sourceType === 'shipment' ? '发货记录' : '安装记录';

  const placeholders = sourceIds.map(() => '?').join(',');

  // Get records for date/grouping info
  const records = query(
    `SELECT id, record_date FROM ${tableName} WHERE id IN (${placeholders})`,
    sourceIds
  );
  const recordMap = {};
  for (const r of records) {
    recordMap[r.id] = r;
  }

  const attachments = query(
    `SELECT a.* FROM attachments a
     WHERE a.source_type = ? AND a.source_id IN (${placeholders}) AND a.file_type = 'image'
     ORDER BY a.source_id, a.id`,
    [sourceType, ...sourceIds]
  );

  // Check if there's anything to show at all
  const hasItems = perRecordItems && Object.values(perRecordItems).some(arr => arr && arr.length > 0);
  if (!attachments.length && !hasItems) {
    return null; // Nothing to show — no images and no items
  }

  // 2. Group images by source_id
  const grouped = {};
  for (const att of attachments) {
    if (!grouped[att.source_id]) grouped[att.source_id] = [];
    grouped[att.source_id].push(att);
  }

  // 3. Extract original <w:sectPr> block from XML (will be moved into section-break paragraph)
  const sectPrMatch = xml.match(/<w:sectPr[\s\S]*?<\/w:sectPr>/);
  const originalSectPr = sectPrMatch ? sectPrMatch[0] : '';
  // Remove original sectPr from its position (before </w:body>)
  let bodyXml = xml;
  if (sectPrMatch) {
    bodyXml = xml.substring(0, sectPrMatch.index) + xml.substring(sectPrMatch.index + sectPrMatch[0].length);
  }

  // 4. Read rels and compute starting IDs
  let relsXml;
  try {
    relsXml = zip.readAsText('word/_rels/document.xml.rels');
  } catch (_e) {
    relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`;
  }

  let nextRId = getMaxRId(relsXml) + 1;
  let nextDrawingId = Math.max(getMaxDrawingId(xml) + 1, 1000);

  // 5. Read content types
  let ctXml;
  try {
    ctXml = zip.readAsText('[Content_Types].xml');
  } catch (_e) {
    ctXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>`;
  }

  // 6. Collect all images (flat list for the grid table), grouped by record for headings
  const imageMetas = [];     // { zipPath, buffer, rId, target }
  const tableEntries = [];   // { rId, size, drawingId, imageName } — for the grid table
  const newContentTypes = new Set();

  // Group headings + images + items per record
  const recordSections = []; // { heading, entries: [...], itemRows: [...] }

  for (const sid of sourceIds) {
    const imgs = grouped[sid];
    const items = (perRecordItems && perRecordItems[sid]) || [];

    if ((!imgs || !imgs.length) && !items.length) continue;

    const rec = recordMap[sid];
    const dateStr = rec && rec.record_date ? formatDateShort(rec.record_date) : '';
    const heading = dateStr
      ? `${recordLabel} (${dateStr})`
      : `${recordLabel}`;

    const recordEntries = [];

    // Process images for this record (if any)
    if (imgs && imgs.length) {
      for (const img of imgs) {
      // attachments.file_path is stored RELATIVE (files/<uuid>.<ext>) — resolve
      // against the data dir, never against process.cwd().
      const imgAbsPath = img.file_path ? resolveAttachmentPath(img.file_path) : null;

      // Check file exists
      if (!imgAbsPath || !fs.existsSync(imgAbsPath)) {
        console.warn(`[word-export] 图片文件不存在，跳过: ${img.file_path}`);
        continue;
      }

      // Read image data
      let buffer;
      try {
        buffer = fs.readFileSync(imgAbsPath);
      } catch (err) {
        console.warn(`[word-export] 读取图片失败，跳过: ${img.file_path}`, err.message);
        continue;
      }

      // Determine extension and content type
      const ext = (path.extname(imgAbsPath) || '.jpg').replace(/^\./, '').toLowerCase();
      const zipName = `appendix_img_${nextRId}.${ext}`;
      const zipPath = `word/media/${zipName}`;

      // Register content type for non-png formats
      if (ext !== 'png' && ext !== 'rels' && ext !== 'xml') {
        const key = `Default Extension="${ext}"`;
        if (!ctXml.includes(key)) {
          newContentTypes.add(ext);
        }
      }

      // Fixed square size: all images are 4.8cm × 4.8cm
      const size = calcCellImageSize();

      // Build relationship
      const rId = `rId${nextRId}`;
      const relTarget = `media/${zipName}`;
      const drawingId = nextDrawingId;
      const imgName = img.original_name || `图片${nextRId}`;

      nextRId++;
      nextDrawingId++;

      recordEntries.push({ rId, size, drawingId, imgName });

      imageMetas.push({
        zipPath,
        buffer,
        rId,
        target: relTarget,
      });
    }
    } // end if (imgs && imgs.length)

    // Always push the record section if it has images or items
    if (recordEntries.length > 0 || items.length > 0) {
      recordSections.push({ heading, entries: recordEntries, itemRows: items });
    }
  }

  // If no images AND no items across all records, don't add the appendix
  if (imageMetas.length === 0 && recordSections.length === 0) {
    return null;
  }

  // 7. Build appendix XML
  const appendixParts = [];

  // 7a. Section-break paragraph: embeds the ORIGINAL <w:sectPr> inside <w:pPr>
  //     This ends the main document section before the appendix begins.
  appendixParts.push(
    `<w:p>` +
    `<w:pPr><w:spacing w:before="400" w:after="0"/></w:pPr>` +
    `</w:p>`
  );
  appendixParts.push(
    `<w:p>` +
    `<w:pPr>` +
    `<w:spacing w:before="200" w:after="200"/>` +
    `<w:jc w:val="center"/>` +
    `<w:rPr>` +
    `<w:rFonts w:ascii="黑体" w:hAnsi="黑体" w:eastAsia="黑体"/>` +
    `<w:b/>` +
    `<w:sz w:val="28"/>` +
    `</w:rPr>` +
    `${originalSectPr}` +
    `</w:pPr>` +
    `</w:p>`
  );

  // 7b. Appendix main title (left-aligned, bold, 黑体 28pt)
  appendixParts.push(
    `<w:p>` +
    `<w:pPr>` +
    `<w:spacing w:before="200" w:after="200"/>` +
    `<w:jc w:val="left"/>` +
    `</w:pPr>` +
    `<w:r>` +
    `<w:rPr>` +
    `<w:rFonts w:ascii="黑体" w:hAnsi="黑体" w:eastAsia="黑体"/>` +
    `<w:b/>` +
    `<w:sz w:val="28"/>` +
    `</w:rPr>` +
    `<w:t xml:space="preserve">附件：现场照片</w:t>` +
    `</w:r>` +
    `</w:p>`
  );

  // 7c. Record sections: heading + item list table + image grid table
  for (const section of recordSections) {
    // Record heading
    appendixParts.push(buildSectionHeadingXml(section.heading));

    // 6-column item list table (if this record has items)
    if (section.itemRows && section.itemRows.length > 0) {
      appendixParts.push(
        `<w:p><w:pPr><w:spacing w:before="0" w:after="60"/></w:pPr></w:p>`
      );
      appendixParts.push(buildItemListTableXml(section.itemRows));
    }

    // 3-column image table (if this record has images)
    if (section.entries && section.entries.length > 0) {
      // Small gap before the image table
      if (section.itemRows && section.itemRows.length > 0) {
        appendixParts.push(
          `<w:p><w:pPr><w:spacing w:before="0" w:after="60"/></w:pPr></w:p>`
        );
      }
      appendixParts.push(buildAppendixTableXml(section.entries));
    }
  }

  // 7d. Gap paragraph after the table
  appendixParts.push(
    `<w:p><w:pPr><w:spacing w:before="0" w:after="100"/></w:pPr></w:p>`
  );

  // 7e. Clean closing <w:sectPr> for the appendix section (no header/footer refs)
  appendixParts.push(
    `<w:sectPr>` +
    `<w:pgSz w:w="11906" w:h="16838"/>` +
    `<w:pgMar w:top="1440" w:right="1800" w:bottom="1440" w:left="1800" w:header="851" w:footer="992" w:gutter="0"/>` +
    `<w:pgNumType w:fmt="decimal"/>` +
    `<w:cols w:space="425" w:num="1"/>` +
    `<w:docGrid w:type="lines" w:linePitch="312" w:charSpace="0"/>` +
    `</w:sectPr>`
  );

  // 8. Insert appendix before </w:body>
  const appendixXml = appendixParts.join('');
  const bodyEndPos = bodyXml.lastIndexOf('</w:body>');
  const modifiedDocXml = bodyEndPos >= 0
    ? bodyXml.substring(0, bodyEndPos) + appendixXml + bodyXml.substring(bodyEndPos)
    : bodyXml + appendixXml;

  // 9. Add relationships to document.xml.rels
  let modifiedRelsXml = relsXml;
  for (const meta of imageMetas) {
    const rel = `\n<Relationship Id="${escapeXml(meta.rId)}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${escapeXml(meta.target)}"/>`;
    const closingTag = '</Relationships>';
    modifiedRelsXml = modifiedRelsXml.replace(closingTag, rel + closingTag);
  }

  // 10. Update content types if needed
  let modifiedContentTypesXml = ctXml;
  let needsContentTypeUpdate = false;
  for (const ext of newContentTypes) {
    const mime = EXT_TO_MIME[ext] || 'application/octet-stream';
    const def = `\n<Default Extension="${ext}" ContentType="${mime}"/>`;
    const closingTag = '</Types>';
    if (!modifiedContentTypesXml.includes(`Extension="${ext}"`)) {
      modifiedContentTypesXml = modifiedContentTypesXml.replace(closingTag, def + closingTag);
      needsContentTypeUpdate = true;
    }
  }

  return {
    modifiedDocXml,
    modifiedRelsXml,
    needsContentTypeUpdate,
    modifiedContentTypesXml,
    imageFiles: imageMetas,
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatDateShort(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;
}

// ---------------------------------------------------------------------------

module.exports = { buildImageAppendix, buildItemListTableXml, getImageDimensions, emuFromPixel, calcDisplaySize, calcCellImageSize, getMaxRId, getMaxDrawingId };
