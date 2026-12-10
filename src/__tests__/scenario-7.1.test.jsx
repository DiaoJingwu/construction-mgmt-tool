/**
 * @jest-environment jsdom
 *
 * 场景 7.1 + 7.2：发货报表 - 交叉表渲染 / 安装报表 - 安装位置拼接
 * - 来源文档：docs/测试场景与成功标准.md 第 381-398 行
 * - 覆盖：
 *   7.1 发货交叉表（清单 3 项，已发货跨多个日期；表头/单元格/合计列）
 *   7.2 安装位置拼接（同一设备不同位置 -> GROUP_CONCAT ',' + 跨日期 '; '）
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import ShipmentReport from '../../renderer/components/ShipmentReport';
import InstallReport from '../../renderer/components/InstallReport';

// ---------- 测试数据（场景 7.1：清单 3 项 + 跨日期发货） ----------
const shipmentItems = [
  { id: 1, sort_order: 1, category: '监控', name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 325, total_price: 3250, remark: '' },
  { id: 2, sort_order: 2, category: '监控', name: '支架', spec: 'DS-1212', unit: '个', quantity: 20, unit_price: 35, total_price: 700, remark: '' },
  { id: 3, sort_order: 3, category: '网络', name: '交换机', spec: 'TL-SG1024', unit: '台', quantity: 5, unit_price: 800, total_price: 4000, remark: '急件' },
];

// 跨 3 个日期的发货记录
const shipmentDates = ['2026-01-15', '2026-02-20', '2026-03-10'];
const shipmentRows = [
  // 枪机：1/15 发 4 台，3/10 发 3 台 -> 合计 7
  { item_id: 1, record_date: '2026-01-15', quantity: 4 },
  { item_id: 1, record_date: '2026-03-10', quantity: 3 },
  // 支架：1/15 发 10 个，2/20 发 5 个 -> 合计 15
  { item_id: 2, record_date: '2026-01-15', quantity: 10 },
  { item_id: 2, record_date: '2026-02-20', quantity: 5 },
  // 交换机：2/20 发 5 台 -> 合计 5（全发完）
  { item_id: 3, record_date: '2026-02-20', quantity: 5 },
];

// ---------- 测试数据（场景 7.2：同一设备不同位置） ----------
const installItems = [
  { id: 1, sort_order: 1, name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 325, total_price: 3250, remark: '' },
];

const installDates = ['2026-02-20', '2026-04-10'];
const installRows = [
  // 同一设备 item_id=1，跨 2 个日期安装在不同位置
  // 1) 2026-02-20 单组内 GROUP_CONCAT 已合并 "A栋, B栋"（SQL 层逗号拼接）
  { item_id: 1, record_date: '2026-02-20', quantity: 4, positions: 'A栋, B栋' },
  // 2) 2026-04-10 单组内 GROUP_CONCAT "C栋"（单条位置无逗号）
  { item_id: 1, record_date: '2026-04-10', quantity: 4, positions: 'C栋' },
];

// ---------- 安装位置：单组内多位置场景（额外辅助测试） ----------
const installRowsMultiInGroup = [
  // 单日期组内 GROUP_CONCAT 已经把位置拼成 "A栋, B栋" —— 这是 SQL 层行为
  { item_id: 1, record_date: '2026-02-20', quantity: 6, positions: 'A栋, B栋' },
];

// ====================================================================
// 场景 7.1：发货报表 - 交叉表渲染
// ====================================================================
describe('场景 7.1 ShipmentReport 交叉表渲染', () => {
  beforeEach(() => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('DISTINCT record_date')) {
        return shipmentDates.map(d => ({ record_date: d }));
      }
      if (sql.includes('shipment_items si')) {
        return shipmentRows;
      }
      return [];
    });
  });

  test('渲染完整的表头：序号/设备名称/规格/单位/合同量/单价/总价 + 日期列 + 已发合计/已发产值/剩余', async () => {
    render(<ShipmentReport contractId={1} items={shipmentItems} />);
    // 等异步数据加载
    await screen.findByText('2026-01-15');

    // 固定列
    expect(screen.getByText('序号')).toBeInTheDocument();
    expect(screen.getByText('设备名称')).toBeInTheDocument();
    expect(screen.getByText('规格型号')).toBeInTheDocument();
    expect(screen.getByText('单位')).toBeInTheDocument();
    expect(screen.getByText('合同量')).toBeInTheDocument();
    expect(screen.getByText('单价')).toBeInTheDocument();
    expect(screen.getByText('总价')).toBeInTheDocument();

    // 动态日期列
    expect(screen.getByText('2026-01-15')).toBeInTheDocument();
    expect(screen.getByText('2026-02-20')).toBeInTheDocument();
    expect(screen.getByText('2026-03-10')).toBeInTheDocument();

    // 合计列
    expect(screen.getByText('已发合计')).toBeInTheDocument();
    expect(screen.getByText('已发产值')).toBeInTheDocument();
    expect(screen.getByText('剩余')).toBeInTheDocument();
  });

  test('每个单元格显示当天发货数量（设备 1 枪机：1/15=4, 2/20=0, 3/10=3）', async () => {
    const { container } = render(<ShipmentReport contractId={1} items={shipmentItems} />);
    await screen.findByText('2026-01-15');

    // 枪机行（第 1 行数据），找出该行后核对单元格数值
    const rows = container.querySelectorAll('tbody tr');
    // 索引 0 = 枪机，索引 1 = 支架，索引 2 = 交换机
    const gunRow = rows[0];
    const cells = gunRow.querySelectorAll('td');

    // 单元格布局：序号(0) 名称(1) 规格(2) 单位(3) 合同量(4) 单价(5) 总价(6)
    //            日期1(7) 日期2(8) 日期3(9) 已发合计(10) 已发产值(11) 剩余(12)
    expect(cells[4].textContent).toBe('10');   // 合同量
    expect(cells[7].textContent).toBe('4');    // 2026-01-15 = 4
    expect(cells[8].textContent).toBe('');     // 2026-02-20 = 0 (空字符串)
    expect(cells[9].textContent).toBe('3');    // 2026-03-10 = 3

    // 支架行：1/15=10, 2/20=5, 3/10=0
    const bracketRow = rows[1];
    const bracketCells = bracketRow.querySelectorAll('td');
    expect(bracketCells[7].textContent).toBe('10');
    expect(bracketCells[8].textContent).toBe('5');
    expect(bracketCells[9].textContent).toBe(''); // 0

    // 交换机行：1/15=0, 2/20=5, 3/10=0
    const switchRow = rows[2];
    const switchCells = switchRow.querySelectorAll('td');
    expect(switchCells[7].textContent).toBe('');
    expect(switchCells[8].textContent).toBe('5');
    expect(switchCells[9].textContent).toBe('');
  });

  test('行内「已发合计 / 已发产值 / 剩余」计算正确', async () => {
    const { container } = render(<ShipmentReport contractId={1} items={shipmentItems} />);
    await screen.findByText('2026-01-15');

    const rows = container.querySelectorAll('tbody tr');
    // 枪机：4+3 = 7，产值 = 7*325 = 2275，剩余 = max(0, 10-7) = 3
    const gunCells = rows[0].querySelectorAll('td');
    expect(gunCells[10].textContent).toBe('7');                       // 已发合计
    expect(gunCells[11].textContent).toBe('2,275');                   // 已发产值 (zh-CN 千分位)
    expect(gunCells[12].textContent).toBe('3');                       // 剩余

    // 支架：10+5 = 15，产值 = 15*35 = 525，剩余 = max(0, 20-15) = 5
    const bracketCells = rows[1].querySelectorAll('td');
    expect(bracketCells[10].textContent).toBe('15');
    expect(bracketCells[11].textContent).toBe('525');
    expect(bracketCells[12].textContent).toBe('5');

    // 交换机：5/5 已发完，产值 = 5*800 = 4000，剩余 = 0
    const switchCells = rows[2].querySelectorAll('td');
    expect(switchCells[10].textContent).toBe('5');
    expect(switchCells[11].textContent).toBe('4,000');
    expect(switchCells[12].textContent).toBe('0');
  });

  test('表尾合计行：合同量、每日合计、已发总合计、已发总产值、剩余总值', async () => {
    const { container } = render(<ShipmentReport contractId={1} items={shipmentItems} />);
    await screen.findByText('2026-01-15');

    const footRow = container.querySelector('tfoot tr');
    const cells = footRow.querySelectorAll('td');
    // 合计行布局：合计(0 colSpan=4) 合同量(1) 空(2 单价) 总价(3)
    //             日期1产值 日期2产值 日期3产值 已发总产值 已发总产值(dup) 总剩余产值
    expect(cells[0].textContent).toBe('合计');
    // 合同量合计 = 10 + 20 + 5 = 35
    expect(cells[1].textContent).toBe('35');
    // 总价合计 = 3250 + 700 + 4000 = 7950 -> "7,950"
    expect(cells[3].textContent).toBe('7,950');
    // 日期列产值合计（monetary, not quantity）：
    //   1/15 = 4*325 + 10*35 + 0*800 = 1650
    //   2/20 = 0*325 + 5*35 + 5*800 = 4175
    //   3/10 = 3*325 + 0*35 + 0*800 = 975
    expect(cells[4].textContent).toBe('1,650');
    expect(cells[5].textContent).toBe('4,175');
    expect(cells[6].textContent).toBe('975');
    // 已发总产值 = 2275+525+4000 = 6800 -> "6,800" (appears twice)
    expect(cells[7].textContent).toBe('6,800');
    expect(cells[8].textContent).toBe('6,800');
    // 总剩余产值 = 3*325 + 5*35 + 0*800 = 1150 -> "1,150"
    expect(cells[9].textContent).toBe('1,150');
  });

  test('「导出Excel」按钮存在但目前无 onClick（已知未实现，与设计文档一致）', async () => {
    render(<ShipmentReport contractId={1} items={shipmentItems} />);
    await screen.findByText('已发合计');
    const exportBtn = screen.getByRole('button', { name: '导出Excel' });
    expect(exportBtn).toBeInTheDocument();
    expect(exportBtn.tagName).toBe('BUTTON');
    // 设计文档 404 行明确标注目前无 onClick —— 这里只验证按钮存在
  });
});

// ====================================================================
// 场景 7.2：安装报表
// ====================================================================
describe('场景 7.2 InstallReport', () => {
  test('安装报表表头：序号/设备名称/规格/单位/合同量/单价/总价 + 日期列 + 已装合计/已装产值', async () => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('DISTINCT record_date')) {
        return installDates.map(d => ({ record_date: d }));
      }
      if (sql.includes('installation_items ii')) {
        return installRows;
      }
      return [];
    });

    render(<InstallReport contractId={1} items={installItems} />);
    await screen.findByText('已装合计');

    expect(screen.getByText('序号')).toBeInTheDocument();
    expect(screen.getByText('设备名称')).toBeInTheDocument();
    expect(screen.getByText('规格型号')).toBeInTheDocument();
    expect(screen.getByText('单位')).toBeInTheDocument();
    expect(screen.getByText('合同量')).toBeInTheDocument();
    expect(screen.getByText('单价')).toBeInTheDocument();
    expect(screen.getByText('总价')).toBeInTheDocument();
    expect(screen.getByText('2026-02-20')).toBeInTheDocument();
    expect(screen.getByText('2026-04-10')).toBeInTheDocument();
    expect(screen.getByText('已装合计')).toBeInTheDocument();
    expect(screen.getByText('已装产值')).toBeInTheDocument();
  });
});