/**
 * Unit tests for word-export-utils.js
 *
 * Tests image dimension detection, EMU conversion, display sizing,
 * and ID parsing — all pure functions that don't need IPC mocking.
 */

// We need to mock database.js before requiring the module
jest.mock('../main/database', () => ({
  query: jest.fn(() => []),
  run: jest.fn(() => ({ changes: 0, lastInsertRowid: 0 })),
}));

const {
  getImageDimensions,
  emuFromPixel,
  calcDisplaySize,
  calcCellImageSize,
  getMaxRId,
  getMaxDrawingId,
  buildItemListTableXml,
} = require('../main/word-export-utils');

const fs = require('fs');
const path = require('path');

// ---------------------------------------------------------------------------
// Test helpers — create tiny valid image files on disk
// ---------------------------------------------------------------------------

const TMP_DIR = path.join(__dirname, '__tmp_images__');

function ensureTmpDir() {
  if (!fs.existsSync(TMP_DIR)) fs.mkdirSync(TMP_DIR, { recursive: true });
}

function cleanTmpDir() {
  if (fs.existsSync(TMP_DIR)) {
    fs.readdirSync(TMP_DIR).forEach(f => fs.unlinkSync(path.join(TMP_DIR, f)));
    fs.rmdirSync(TMP_DIR);
  }
}

/** Create a minimal valid 2x2 PNG (red pixel). */
function createPng(w, h) {
  // Minimal PNG: signature + IHDR + IDAT + IEND
  // We'll build a proper tiny PNG
  const zlib = require('zlib');

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  // IHDR chunk
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(w, 0);  // width
  ihdrData.writeUInt32BE(h, 4);  // height
  ihdrData[8] = 8;   // bit depth
  ihdrData[9] = 2;   // color type (RGB)
  ihdrData[10] = 0;  // compression
  ihdrData[11] = 0;  // filter
  ihdrData[12] = 0;  // interlace
  const ihdr = makePngChunk('IHDR', ihdrData);

  // IDAT chunk — raw scanlines (filter byte + RGB per pixel)
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 3)] = 0; // filter none
    for (let x = 0; x < w; x++) {
      const off = y * (1 + w * 3) + 1 + x * 3;
      raw[off] = 255;     // R
      raw[off + 1] = 0;   // G
      raw[off + 2] = 0;   // B
    }
  }
  const compressed = zlib.deflateSync(raw);
  const idat = makePngChunk('IDAT', compressed);

  // IEND chunk
  const iend = makePngChunk('IEND', Buffer.alloc(0));

  return Buffer.concat([signature, ihdr, idat, iend]);
}

function makePngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeB = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeB, data]);
  const crc = crc32(crcInput);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc, 0);
  return Buffer.concat([len, typeB, data, crcBuf]);
}

// Simple CRC32 for PNG chunks
function crc32(buf) {
  let crc = 0xffffffff;
  const table = makeCrcTable();
  for (let i = 0; i < buf.length; i++) {
    crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xff];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

let _crcTable = null;
function makeCrcTable() {
  if (_crcTable) return _crcTable;
  _crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    _crcTable[n] = c;
  }
  return _crcTable;
}

/** Create a minimal valid JPEG (1x1 black pixel). */
function createJpeg(w, h) {
  // Minimal JPEG: SOI + APP0 + DQT + SOF0 + DHT + SOS + ECS + EOI
  // We'll use a simplified approach — create a minimal valid JPEG
  const parts = [];

  // SOI
  parts.push(Buffer.from([0xff, 0xd8]));

  // APP0 (JFIF)
  const app0 = Buffer.alloc(18);
  app0[0] = 0xff; app0[1] = 0xe0;
  app0.writeUInt16BE(16, 2); // length
  app0.write('JFIF\0', 4);
  app0[9] = 1; app0[10] = 1; // version 1.1
  app0[11] = 0; // density unit
  app0.writeUInt16BE(72, 12); // x density
  app0.writeUInt16BE(72, 14); // y density
  app0[16] = 0; app0[17] = 0;
  parts.push(app0);

  // DQT
  const dqtData = Buffer.alloc(67);
  dqtData[0] = 0xff; dqtData[1] = 0xdb;
  dqtData.writeUInt16BE(65, 2); // length
  dqtData[4] = 0; // table id + precision
  // Simple quantization table (all 1s)
  for (let i = 0; i < 64; i++) dqtData[5 + i] = 1;
  parts.push(dqtData);

  // SOF0 (baseline DCT)
  const sofData = Buffer.alloc(19);
  sofData[0] = 0xff; sofData[1] = 0xc0;
  sofData.writeUInt16BE(17, 2); // length
  sofData[4] = 8; // precision
  sofData.writeUInt16BE(h, 5); // height
  sofData.writeUInt16BE(w, 7); // width
  sofData[9] = 3; // 3 components
  sofData[10] = 1; sofData[11] = 0x22; sofData[12] = 0; // component 1
  sofData[13] = 2; sofData[14] = 0x11; sofData[15] = 1; // component 2
  sofData[16] = 3; sofData[17] = 0x11; sofData[18] = 1; // component 3
  parts.push(sofData);

  // DHT (Huffman tables) — minimal
  const makeDht = (tcTh, ...counts) => {
    const totalSymbols = counts.reduce((a, b) => a + b, 0);
    const buf = Buffer.alloc(4 + 16 + totalSymbols);
    buf[0] = 0xff; buf[1] = 0xc4;
    buf.writeUInt16BE(2 + 16 + totalSymbols, 2);
    buf[4] = tcTh;
    for (let i = 0; i < 16; i++) buf[5 + i] = counts[i] || 0;
    for (let i = 0; i < totalSymbols; i++) buf[21 + i] = i;
    return buf;
  };
  parts.push(makeDht(0x00, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)); // DC lum
  parts.push(makeDht(0x01, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)); // DC chrom
  parts.push(makeDht(0x10, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)); // AC lum
  parts.push(makeDht(0x11, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)); // AC chrom

  // SOS — start of scan
  const sosData = Buffer.alloc(14);
  sosData[0] = 0xff; sosData[1] = 0xda;
  sosData.writeUInt16BE(12, 2);
  sosData[4] = 3; // 3 components
  sosData[5] = 1; sosData[6] = 0x00;
  sosData[7] = 2; sosData[8] = 0x11;
  sosData[9] = 3; sosData[10] = 0x11;
  sosData[11] = 0; sosData[12] = 63; sosData[13] = 0;
  parts.push(sosData);

  // Entropy coded data — encoded 8x8 blocks for all pixels
  // Each MCU for 4:4:4 = 3 blocks of 8x8
  const mcuRows = Math.ceil(h / 8);
  const mcuCols = Math.ceil(w / 8);
  const totalMcus = mcuRows * mcuCols;

  // Encode DC=0 (average gray) for each block
  const ecsData = [];
  for (let i = 0; i < totalMcus; i++) {
    // Component 1 (Y): DC=0 → Huffman code for category 0
    ecsData.push(0x00); // DC code 00 = category 0
    // EOB for AC
    ecsData.push(0x00); // AC code 00 = EOB

    // Component 2 (Cb): same
    ecsData.push(0x00);
    ecsData.push(0x00);

    // Component 3 (Cr): same
    ecsData.push(0x00);
    ecsData.push(0x00);
  }
  parts.push(Buffer.from(ecsData));

  // EOI
  parts.push(Buffer.from([0xff, 0xd9]));

  return Buffer.concat(parts);
}

/** Create a minimal valid GIF (2x2). */
function createGif(w, h) {
  const buf = Buffer.alloc(35); // minimal size
  // Signature
  buf.write('GIF89a', 0);
  // Width & height (little-endian)
  buf.writeUInt16LE(w, 6);
  buf.writeUInt16LE(h, 8);
  // Global color table flag: 0xf7 (has GCT, 256 colors)
  // Actually let's use a simpler approach: 0x00 (no GCT) won't work, need at least minimal
  // Packed field: 1 001 0 001 = has GCT, 3 bits = 8 colors
  buf[10] = 0x91; // 1 001 0 001
  buf[11] = 0;    // background color index
  buf[12] = 0;    // pixel aspect ratio
  // Global color table: 8 colors × 3 bytes = 24 bytes
  for (let i = 0; i < 8; i++) {
    buf[13 + i * 3] = i * 32;     // R
    buf[13 + i * 3 + 1] = i * 32; // G
    buf[13 + i * 3 + 2] = i * 32; // B
  }
  // No image descriptor / blocks needed for dimension test
  // Actually GIF readers parse the Logical Screen Descriptor for dimensions
  // which are at bytes 6-9. The rest doesn't matter for our parser.
  return buf;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('getImageDimensions', () => {
  beforeAll(() => {
    ensureTmpDir();
  });

  afterAll(() => {
    cleanTmpDir();
  });

  test('reads PNG dimensions correctly (100x50)', () => {
    const png = createPng(100, 50);
    const fp = path.join(TMP_DIR, 'test.png');
    fs.writeFileSync(fp, png);
    const dims = getImageDimensions(fp);
    expect(dims).toEqual({ width: 100, height: 50 });
  });

  test('reads PNG dimensions correctly (1x1)', () => {
    const png = createPng(1, 1);
    const fp = path.join(TMP_DIR, 'test_1x1.png');
    fs.writeFileSync(fp, png);
    const dims = getImageDimensions(fp);
    expect(dims).toEqual({ width: 1, height: 1 });
  });

  test('reads JPEG dimensions correctly', () => {
    const jpg = createJpeg(64, 48);
    const fp = path.join(TMP_DIR, 'test.jpg');
    fs.writeFileSync(fp, jpg);
    const dims = getImageDimensions(fp);
    expect(dims).toEqual({ width: 64, height: 48 });
  });

  test('reads GIF dimensions correctly', () => {
    const gif = createGif(200, 100);
    const fp = path.join(TMP_DIR, 'test.gif');
    fs.writeFileSync(fp, gif);
    const dims = getImageDimensions(fp);
    expect(dims.width).toBe(200);
    expect(dims.height).toBe(100);
  });

  test('returns null for non-existent file', () => {
    const dims = getImageDimensions(path.join(TMP_DIR, 'nonexistent.png'));
    expect(dims).toBeNull();
  });

  test('returns null for empty file', () => {
    const fp = path.join(TMP_DIR, 'empty.dat');
    fs.writeFileSync(fp, Buffer.alloc(0));
    const dims = getImageDimensions(fp);
    expect(dims).toBeNull();
  });

  test('returns null for non-image binary data', () => {
    const fp = path.join(TMP_DIR, 'random.bin');
    fs.writeFileSync(fp, Buffer.alloc(1024, 'A'));
    const dims = getImageDimensions(fp);
    expect(dims).toBeNull();
  });
});

describe('emuFromPixel', () => {
  test('converts pixels to EMU at 96 DPI', () => {
    expect(emuFromPixel(1)).toBe(9525);
  });

  test('converts 100 pixels', () => {
    expect(emuFromPixel(100)).toBe(952500);
  });

  test('converts 0 pixels', () => {
    expect(emuFromPixel(0)).toBe(0);
  });

  test('rounds fractional results', () => {
    // 1.5 * 9525 = 14287.5 → 14288
    const result = emuFromPixel(1.5);
    expect(result).toBe(14288);
  });
});

describe('calcDisplaySize', () => {
  test('scales landscape image to max width', () => {
    // 2000x1000 image should scale to MAX_WIDTH_EMU wide
    const size = calcDisplaySize(2000, 1000);
    expect(size.width).toBeLessThanOrEqual(5500000);
    // height should be exactly half of width (since 2000:1000 = 2:1)
    expect(size.height).toBe(Math.round(size.width / 2));
  });

  test('keeps small images at actual size', () => {
    const size = calcDisplaySize(100, 75);
    expect(size.width).toBe(emuFromPixel(100));
    expect(size.height).toBe(emuFromPixel(75));
  });

  test('handles zero dimensions with fallback', () => {
    const size = calcDisplaySize(0, 0);
    // Fallback: 288x216 pixels in EMU
    expect(size.width).toBe(emuFromPixel(288));
    expect(size.height).toBe(emuFromPixel(216));
  });

  test('handles negative dimensions with fallback', () => {
    const size = calcDisplaySize(-1, -1);
    expect(size.width).toBe(emuFromPixel(288));
    expect(size.height).toBe(emuFromPixel(216));
  });

  test('scales very tall portrait image', () => {
    // 500x2000 — should still cap width, height scales proportionally
    const size = calcDisplaySize(500, 2000);
    expect(size.width).toBe(emuFromPixel(500)); // won't exceed cap
    expect(size.height).toBe(emuFromPixel(2000));
  });
});

describe('calcCellImageSize', () => {
  test('returns fixed square 4.8cm × 4.8cm (1728000 EMU)', () => {
    const size = calcCellImageSize(1920, 1080);
    expect(size.width).toBe(1728000);
    expect(size.height).toBe(1728000);
  });

  test('returns fixed square regardless of input dimensions', () => {
    const size1 = calcCellImageSize(100, 100);
    const size2 = calcCellImageSize(4000, 3000);
    const size3 = calcCellImageSize(500, 2000);
    expect(size1).toEqual({ width: 1728000, height: 1728000 });
    expect(size2).toEqual({ width: 1728000, height: 1728000 });
    expect(size3).toEqual({ width: 1728000, height: 1728000 });
  });

  test('returns fixed square with zero/negative input', () => {
    const size = calcCellImageSize(0, 0);
    expect(size).toEqual({ width: 1728000, height: 1728000 });
  });

  test('returns fixed square with no arguments', () => {
    const size = calcCellImageSize();
    expect(size).toEqual({ width: 1728000, height: 1728000 });
  });
});

describe('getMaxRId', () => {
  test('extracts max rId from rels XML', () => {
    const xml = `<?xml version="1.0"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="..." Target="styles.xml"/>
  <Relationship Id="rId5" Type="..." Target="fontTable.xml"/>
  <Relationship Id="rId3" Type="..." Target="header1.xml"/>
</Relationships>`;
    expect(getMaxRId(xml)).toBe(5);
  });

  test('returns 0 for empty rels', () => {
    const xml = `<?xml version="1.0"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
</Relationships>`;
    expect(getMaxRId(xml)).toBe(0);
  });

  test('handles rels with no numeric rIds', () => {
    const xml = `<Relationships></Relationships>`;
    expect(getMaxRId(xml)).toBe(0);
  });

  test('handles project acceptance template rels (rId1-rId7)', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId7" Type="...fontTable" Target="fontTable.xml"/>
  <Relationship Id="rId6" Type="...customXml" Target="../customXml/item1.xml"/>
  <Relationship Id="rId5" Type="...theme" Target="theme/theme1.xml"/>
  <Relationship Id="rId4" Type="...footer" Target="footer1.xml"/>
  <Relationship Id="rId3" Type="...header" Target="header1.xml"/>
  <Relationship Id="rId2" Type="...settings" Target="settings.xml"/>
  <Relationship Id="rId1" Type="...styles" Target="styles.xml"/>
</Relationships>`;
    expect(getMaxRId(xml)).toBe(7);
  });
});

describe('getMaxDrawingId', () => {
  test('extracts max drawing ID from docPr elements', () => {
    const xml = `<w:document>
      <wp:docPr id="1" name="pic1"/>
      <wp:docPr id="52" name="pic52"/>
      <pic:cNvPr id="53" name="pic53"/>
    </w:document>`;
    expect(getMaxDrawingId(xml)).toBe(53);
  });

  test('returns 0 when no drawing IDs exist', () => {
    const xml = `<w:document><w:body><w:p>Hello</w:p></w:body></w:document>`;
    expect(getMaxDrawingId(xml)).toBe(0);
  });
});

describe('buildItemListTableXml', () => {
  const sampleItems = [
    { seq: 1, name: '枪机', spec: 'DS-2CD', unit: '台', qty: 10, remark: '一楼大厅' },
    { seq: 2, name: '补:支架', spec: 'DS-1212', unit: '个', qty: 5, remark: '' },
  ];

  test('returns a string containing table OOXML elements', () => {
    const result = buildItemListTableXml(sampleItems);
    expect(typeof result).toBe('string');
    expect(result).toContain('<w:tbl>');
    expect(result).toContain('</w:tbl>');
    expect(result).toContain('<w:tblGrid>');
  });

  test('includes all 6 column headers', () => {
    const result = buildItemListTableXml(sampleItems);
    expect(result).toContain('序号');
    expect(result).toContain('设备名称');
    expect(result).toContain('规格型号');
    expect(result).toContain('单位');
    expect(result).toContain('数量');
    expect(result).toContain('备注(位置)');
  });

  test('includes data row values', () => {
    const result = buildItemListTableXml(sampleItems);
    expect(result).toContain('枪机');
    expect(result).toContain('DS-2CD');
    expect(result).toContain('一楼大厅');
    expect(result).toContain('补:支架');
    expect(result).toContain('10');
    expect(result).toContain('5');
  });

  test('escapes XML special characters in data', () => {
    const items = [{ seq: 1, name: 'A & B', spec: '<test>', unit: '台', qty: 1, remark: '"quoted"' }];
    const result = buildItemListTableXml(items);
    expect(result).toContain('A &amp; B');
    expect(result).toContain('&lt;test&gt;');
    expect(result).toContain('&quot;quoted&quot;');
  });

  test('handles empty items array gracefully', () => {
    const result = buildItemListTableXml([]);
    expect(typeof result).toBe('string');
    expect(result).toContain('<w:tbl>');
    expect(result).toContain('</w:tbl>');
    // Should have header row but no data rows
    expect((result.match(/<w:tr>/g) || []).length).toBe(1); // Only header row
  });
});
