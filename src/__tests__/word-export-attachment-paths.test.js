/**
 * Regression tests: buildImageAppendix must resolve RELATIVE attachment paths
 * (files/<uuid>.<ext>) through paths.resolveAttachmentPath().
 *
 * Bug: word-export-utils.js called fs.existsSync(img.file_path) directly.
 * With relative paths that resolves against process.cwd(), which in the
 * PACKAGED app is not the data dir → every image was silently skipped and the
 * 项目验收单 / 到货确认单 came out with no photos.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');

const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'wordexp-'));
// `mock`-prefixed so the hoisted jest.mock factory below may reference it.
const mockDataDir = path.join(TMP_ROOT, 'data');
const DATA_DIR = mockDataDir;
const FILES_DIR = path.join(DATA_DIR, 'files');

jest.mock('../main/database', () => ({
  query: jest.fn(),
  run: jest.fn(() => ({ changes: 0, lastInsertRowid: 0 })),
}));

jest.mock('../main/paths', () => {
  const p = require('path');
  return {
    getDataDir: () => mockDataDir,
    getFilesDir: () => p.join(mockDataDir, 'files'),
    resolveAttachmentPath: (rel) =>
      p.isAbsolute(rel) ? rel : p.join(mockDataDir, rel),
  };
});

const { query } = require('../main/database');
const { buildImageAppendix } = require('../main/word-export-utils');

/** Minimal 1x1 PNG. */
const PNG_1X1 = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010806000000' +
  '1f15c4890000000a49444154789c6360000002000100' +
  '05fe02fea7c6d3610000000049454e44ae426082',
  'hex'
);

const FAKE_ZIP = {
  readAsText: (name) => {
    if (name === 'word/_rels/document.xml.rels') {
      return '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="t" Target="styles.xml"/></Relationships>';
    }
    return '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="png" ContentType="image/png"/></Types>';
  },
};

const DOC_XML =
  '<w:document><w:body><w:p/><w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>';

beforeAll(() => {
  fs.mkdirSync(FILES_DIR, { recursive: true });
  fs.writeFileSync(path.join(FILES_DIR, 'photo-1.png'), PNG_1X1);
});

afterAll(() => {
  fs.rmSync(TMP_ROOT, { recursive: true, force: true });
});

function stubQueries({ recordDate = '2026-08-02', filePath }) {
  query.mockReset();
  query.mockImplementation((sql) => {
    if (/FROM installations/.test(sql) || /FROM shipments/.test(sql)) {
      return [{ id: 7, record_date: recordDate }];
    }
    if (/FROM attachments/.test(sql)) {
      return [
        {
          id: 1,
          source_type: 'installation',
          source_id: 7,
          file_type: 'image',
          file_path: filePath,
          original_name: '现场照片.png',
        },
      ];
    }
    return [];
  });
}

describe('buildImageAppendix — attachment path resolution', () => {
  test('embeds an image stored under a RELATIVE path (files/<name>)', () => {
    stubQueries({ filePath: 'files/photo-1.png' });

    const result = buildImageAppendix({
      sourceType: 'installation',
      sourceIds: [7],
      zip: FAKE_ZIP,
      xml: DOC_XML,
      perRecordItems: {},
    });

    expect(result).not.toBeNull();
    expect(result.imageFiles).toHaveLength(1);
    expect(result.imageFiles[0].buffer.equals(PNG_1X1)).toBe(true);
    expect(result.imageFiles[0].zipPath).toMatch(/^word\/media\/appendix_img_\d+\.png$/);
    // The relationship for the image must be registered
    expect(result.modifiedRelsXml).toContain(result.imageFiles[0].target);
    // And the document must actually reference the drawing
    expect(result.modifiedDocXml).toContain('<w:drawing>');
  });

  test('relative path resolution is independent of process.cwd()', () => {
    stubQueries({ filePath: 'files/photo-1.png' });
    const originalCwd = process.cwd();
    try {
      process.chdir(os.tmpdir());
      const result = buildImageAppendix({
        sourceType: 'installation',
        sourceIds: [7],
        zip: FAKE_ZIP,
        xml: DOC_XML,
        perRecordItems: {},
      });
      expect(result.imageFiles).toHaveLength(1);
    } finally {
      process.chdir(originalCwd);
    }
  });

  test('still embeds images stored under a legacy ABSOLUTE path', () => {
    stubQueries({ filePath: path.join(FILES_DIR, 'photo-1.png') });

    const result = buildImageAppendix({
      sourceType: 'installation',
      sourceIds: [7],
      zip: FAKE_ZIP,
      xml: DOC_XML,
      perRecordItems: {},
    });

    expect(result.imageFiles).toHaveLength(1);
  });

  test('skips (does not throw) when the file is genuinely missing', () => {
    stubQueries({ filePath: 'files/does-not-exist.png' });

    const result = buildImageAppendix({
      sourceType: 'installation',
      sourceIds: [7],
      zip: FAKE_ZIP,
      xml: DOC_XML,
      perRecordItems: {},
    });

    expect(result).toBeNull();
  });
});
