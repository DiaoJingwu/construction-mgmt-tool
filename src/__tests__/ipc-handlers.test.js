const { escapeXml } = require('../main/ipc-handlers');

describe('escapeXml', () => {
  test('escapes ampersand', () => {
    expect(escapeXml('A & B')).toBe('A &amp; B');
  });

  test('escapes less than', () => {
    expect(escapeXml('x < 5')).toBe('x &lt; 5');
  });

  test('escapes greater than', () => {
    expect(escapeXml('5 > 3')).toBe('5 &gt; 3');
  });

  test('escapes double quote', () => {
    expect(escapeXml('say "hello"')).toBe('say &quot;hello&quot;');
  });

  test('escapes single quote', () => {
    expect(escapeXml("it's")).toBe('it&apos;s');
  });

  test('escapes all special characters together', () => {
    expect(escapeXml('a < b & c > d "e" \'f\'')).toBe(
      'a &lt; b &amp; c &gt; d &quot;e&quot; &apos;f&apos;'
    );
  });

  test('returns same string when nothing to escape', () => {
    expect(escapeXml('普通中文文本')).toBe('普通中文文本');
  });

  test('handles numbers', () => {
    expect(escapeXml(123)).toBe('123');
  });

  test('handles empty string', () => {
    expect(escapeXml('')).toBe('');
  });
});
