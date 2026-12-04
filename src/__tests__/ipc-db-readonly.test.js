/**
 * R1 · 只读 SELECT 通道
 *
 * 渲染层的读操作保留 db.query，但主进程强制关键字白名单：
 * 渲染层因此拿不到任何写入通道（详见 src/main/ipc/db.js 文件头）。
 */

const {
  assertReadOnlySelect,
  stripLiteralsAndComments,
  ReadOnlyViolationError,
  FORBIDDEN_KEYWORDS,
} = require('../main/ipc/db');

describe('R1 · 只读通道 assertReadOnlySelect', () => {
  describe('放行', () => {
    test('普通 SELECT', () => {
      expect(() => assertReadOnlySelect('SELECT * FROM contracts WHERE id = ?', [1])).not.toThrow();
    });

    test('带 JOIN / GROUP BY / ORDER BY 的 SELECT', () => {
      const sql = `
        SELECT si2.item_id, COALESCE(SUM(si2.quantity), 0) as total
        FROM shipment_items si2
        JOIN shipments s2 ON si2.shipment_id = s2.id
        WHERE s2.contract_id = ? AND si2.item_id IN (?, ?)
        GROUP BY si2.item_id`;
      expect(() => assertReadOnlySelect(sql, [1, 2, 3])).not.toThrow();
    });

    test('WITH ... SELECT（CTE）', () => {
      const sql = 'WITH t AS (SELECT id FROM contracts) SELECT * FROM t';
      expect(() => assertReadOnlySelect(sql, [])).not.toThrow();
    });

    test('末尾带一个分号仍放行', () => {
      expect(() => assertReadOnlySelect('SELECT 1;', [])).not.toThrow();
    });

    test('字符串字面量里含关键字不误杀', () => {
      expect(() =>
        assertReadOnlySelect("SELECT * FROM contracts WHERE name = 'UPDATE me'", [])
      ).not.toThrow();
    });

    test('注释里含关键字不误杀', () => {
      expect(() =>
        assertReadOnlySelect('SELECT id FROM contracts -- DROP TABLE contracts', [])
      ).not.toThrow();
    });

    test('列名含关键字子串不误杀（total_price / created_at）', () => {
      expect(() =>
        assertReadOnlySelect('SELECT total_price, created_at, is_supplement FROM contract_items', [])
      ).not.toThrow();
    });

    test('params 可以省略', () => {
      expect(() => assertReadOnlySelect('SELECT 1', undefined)).not.toThrow();
    });
  });

  describe('拒绝', () => {
    test('INSERT / UPDATE / DELETE', () => {
      expect(() => assertReadOnlySelect('INSERT INTO contracts (name) VALUES (?)', ['x']))
        .toThrow(ReadOnlyViolationError);
      expect(() => assertReadOnlySelect('UPDATE contracts SET name = ? WHERE id = ?', ['x', 1]))
        .toThrow(ReadOnlyViolationError);
      expect(() => assertReadOnlySelect('DELETE FROM contracts WHERE id = ?', [1]))
        .toThrow(ReadOnlyViolationError);
    });

    test('PRAGMA（sql.js 纯 JS 移植里 query_only 不生效，必须靠应用层拦）', () => {
      expect(() => assertReadOnlySelect('PRAGMA table_info(contracts)', []))
        .toThrow(ReadOnlyViolationError);
    });

    test('DROP / ALTER / CREATE / VACUUM / ATTACH', () => {
      const list = [
        'DROP TABLE contracts',
        'ALTER TABLE contracts ADD COLUMN x TEXT',
        'CREATE TABLE t (a INT)',
        'VACUUM',
        'ATTACH DATABASE \'x\' AS y',
      ];
      list.forEach((sql) => {
        expect(() => assertReadOnlySelect(sql, [])).toThrow(ReadOnlyViolationError);
      });
    });

    test('事务控制语句', () => {
      ['BEGIN', 'COMMIT', 'ROLLBACK', 'SAVEPOINT x', 'RELEASE x'].forEach((sql) => {
        expect(() => assertReadOnlySelect(sql, [])).toThrow(ReadOnlyViolationError);
      });
    });

    test('分号分隔的多语句', () => {
      expect(() => assertReadOnlySelect('SELECT 1; DROP TABLE contracts', []))
        .toThrow(ReadOnlyViolationError);
    });

    test('非字符串 / 空串 SQL', () => {
      expect(() => assertReadOnlySelect('', [])).toThrow(ReadOnlyViolationError);
      expect(() => assertReadOnlySelect(null, [])).toThrow(ReadOnlyViolationError);
      expect(() => assertReadOnlySelect(123, [])).toThrow(ReadOnlyViolationError);
    });

    test('params 不是数组', () => {
      expect(() => assertReadOnlySelect('SELECT 1', 'not-an-array')).toThrow(ReadOnlyViolationError);
    });

    test('params 超过 100 个', () => {
      const many = new Array(101).fill(1);
      expect(() => assertReadOnlySelect('SELECT 1', many)).toThrow(ReadOnlyViolationError);
    });

    test('SQL 过长', () => {
      const long = 'SELECT ' + 'a'.repeat(20001);
      expect(() => assertReadOnlySelect(long, [])).toThrow(ReadOnlyViolationError);
    });
  });

  test('黑名单覆盖所有写关键字', () => {
    ['INSERT', 'UPDATE', 'DELETE', 'DROP', 'ALTER', 'CREATE', 'REPLACE', 'TRUNCATE',
      'PRAGMA', 'ATTACH', 'DETACH', 'VACUUM', 'BEGIN', 'COMMIT', 'ROLLBACK',
      'SAVEPOINT', 'RELEASE', 'REINDEX', 'ANALYZE'].forEach((kw) => {
      expect(FORBIDDEN_KEYWORDS).toContain(kw);
    });
  });

  test('stripLiteralsAndComments 把字面量与注释抹掉', () => {
    expect(stripLiteralsAndComments("SELECT 'DROP' -- x\nFROM t")).not.toContain('DROP');
    expect(stripLiteralsAndComments('/* DROP */ SELECT 1')).not.toContain('DROP');
  });
});
