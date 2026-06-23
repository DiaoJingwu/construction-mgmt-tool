const path = require('path');
const { initInMemory, query, run, transaction, close, setInitSqlPath } = require('../main/database');

beforeAll(() => {
  setInitSqlPath(path.join(__dirname, '..', 'main', 'init.sql'));
});

beforeEach(async () => {
  await initInMemory();
});

afterEach(() => {
  close();
});

describe('Database initialization', () => {
  test('creates all tables', () => {
    const tables = query("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name");
    const tableNames = tables.map(t => t.name);
    expect(tableNames).toContain('contracts');
    expect(tableNames).toContain('contract_items');
    expect(tableNames).toContain('shipments');
    expect(tableNames).toContain('shipment_items');
    expect(tableNames).toContain('installations');
    expect(tableNames).toContain('installation_items');
    expect(tableNames).toContain('outsource_orders');
    expect(tableNames).toContain('outsource_items');
    expect(tableNames).toContain('attachments');
    expect(tableNames).toContain('db_version');
  });
});

describe('Contracts CRUD', () => {
  test('inserts and selects a contract', () => {
    const result = run('INSERT INTO contracts (name, contract_amount) VALUES (?, ?)', ['测试合同', 10000]);
    expect(result.changes).toBe(1);
    expect(result.lastInsertRowid).toBe(1);

    const rows = query('SELECT * FROM contracts WHERE id = ?', [1]);
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('测试合同');
    expect(rows[0].contract_amount).toBe(10000);
  });

  test('updates a contract', () => {
    run('INSERT INTO contracts (name) VALUES (?)', ['旧名称']);
    run('UPDATE contracts SET name = ? WHERE id = ?', ['新名称', 1]);
    const rows = query('SELECT name FROM contracts WHERE id = 1');
    expect(rows[0].name).toBe('新名称');
  });

  test('deletes a contract', () => {
    run('INSERT INTO contracts (name) VALUES (?)', ['待删除']);
    run('DELETE FROM contracts WHERE id = 1');
    const rows = query('SELECT * FROM contracts');
    expect(rows).toHaveLength(0);
  });
});

describe('Contract items with foreign key', () => {
  test('inserts items under a contract', () => {
    run('INSERT INTO contracts (name) VALUES (?)', ['项目A']);
    run(
      'INSERT INTO contract_items (contract_id, sort_order, category, name, spec, unit, quantity, unit_price, total_price) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [1, 1, '监控', '枪机', 'DS-2CD', '台', 10, 325, 3250]
    );

    const items = query('SELECT * FROM contract_items WHERE contract_id = ?', [1]);
    expect(items).toHaveLength(1);
    expect(items[0].name).toBe('枪机');
    expect(items[0].total_price).toBe(3250);
  });

  test('cascades delete when contract is removed', () => {
    run('INSERT INTO contracts (name) VALUES (?)', ['项目A']);
    run('INSERT INTO contract_items (contract_id, name, quantity, unit_price, total_price) VALUES (?, ?, ?, ?, ?)',
      [1, '设备1', 5, 100, 500]);

    run('DELETE FROM contracts WHERE id = 1');
    const items = query('SELECT * FROM contract_items WHERE contract_id = 1');
    expect(items).toHaveLength(0);
  });
});

describe('Transaction support', () => {
  test('commits a transaction', () => {
    transaction(() => {
      run('INSERT INTO contracts (name) VALUES (?)', ['事务合同']);
      run('INSERT INTO contracts (name) VALUES (?)', ['事务合同2']);
    });

    const rows = query('SELECT * FROM contracts');
    expect(rows).toHaveLength(2);
  });

  test('rolls back on error', () => {
    expect(() => {
      transaction(() => {
        run('INSERT INTO contracts (name) VALUES (?)', ['好合同']);
        run('INSERT INTO nonexistent VALUES (1)'); // will fail
      });
    }).toThrow();

    const rows = query('SELECT * FROM contracts');
    expect(rows).toHaveLength(0);
  });
});

describe('Query parameter safety', () => {
  test('prevents SQL injection via params', () => {
    run('INSERT INTO contracts (name) VALUES (?)', ["'; DROP TABLE contracts; --"]);
    const rows = query('SELECT * FROM contracts');
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe("'; DROP TABLE contracts; --");
  });
});
