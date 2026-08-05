/**
 * Regression test for shipment save bug:
 *
 * db.export() (called inside saveDb) resets BOTH last_insert_rowid()
 * and getRowsModified() to 0. If run() queries them AFTER saveDb(),
 * the renderer receives {changes:0, lastInsertRowid:0} and inserts
 * shipment_items with shipment_id=0, producing orphan rows.
 *
 * The fix: capture both values BEFORE calling saveDb().
 */
const path = require('path');
const fs = require('fs');
const os = require('os');

jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: jest.fn(),
    getPath: jest.fn(),
  },
}));

const APPDATA_BACKUP = process.env.APPDATA;

let tempDir;
let database;

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cmt-lastid-'));
  process.env.APPDATA = tempDir;
  jest.resetModules();
  require('electron').app.getAppPath.mockReturnValue(tempDir);
  database = require('../main/database');
});

afterAll(() => {
  process.env.APPDATA = APPDATA_BACKUP;
  if (tempDir && fs.existsSync(tempDir)) {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

describe('run() captures lastInsertRowid before saveDb()', () => {
  beforeEach(async () => {
    await database.initDatabase();
  });

  afterEach(() => {
    database.close();
  });

  test('returns lastInsertRowid > 0 even when saveDb calls db.export()', async () => {
    // First insert: capture the id and use it as FK for second insert
    const r1 = await database.run(
      'INSERT INTO contracts (name) VALUES (?)',
      ['合同A']
    );
    expect(r1.lastInsertRowid).toBeGreaterThan(0);

    // Second insert should also yield a valid lastInsertRowid
    // (the bug returns 0 because db.export() in saveDb() resets the rowid)
    const r2 = await database.run(
      'INSERT INTO contracts (name) VALUES (?)',
      ['合同B']
    );
    expect(r2.lastInsertRowid).toBeGreaterThan(0);
    expect(r2.lastInsertRowid).not.toBe(r1.lastInsertRowid);

    // Verify the FK pattern that broke in production:
    // Insert a parent, then insert a child referencing the parent id.
    const r3 = await database.run(
      'INSERT INTO contracts (name) VALUES (?)',
      ['parent']
    );
    const parentId = r3.lastInsertRowid;
    expect(parentId).toBeGreaterThan(0);

    await database.run(
      'INSERT INTO contract_items (contract_id, name, quantity, unit_price, total_price) VALUES (?, ?, ?, ?, ?)',
      [parentId, '设备A', 5, 100, 500]
    );

    // The child must reference parentId, not 0
    const children = await database.query(
      'SELECT * FROM contract_items WHERE contract_id = ?',
      [parentId]
    );
    expect(children).toHaveLength(1);
    expect(children[0].contract_id).toBe(parentId);
  });

  test('run() returns changes=1 for INSERT', async () => {
    const r = await database.run(
      'INSERT INTO contracts (name) VALUES (?)',
      ['test']
    );
    expect(r.changes).toBe(1);
    expect(r.lastInsertRowid).toBeGreaterThan(0);
  });

  test('two consecutive run() calls return distinct non-zero ids', async () => {
    const ids = [];
    for (let i = 0; i < 3; i++) {
      const r = await database.run(
        'INSERT INTO contracts (name) VALUES (?)',
        [`name-${i}`]
      );
      ids.push(r.lastInsertRowid);
    }
    // All ids must be distinct and non-zero
    expect(new Set(ids).size).toBe(3);
    ids.forEach(id => expect(id).toBeGreaterThan(0));
  });
});
