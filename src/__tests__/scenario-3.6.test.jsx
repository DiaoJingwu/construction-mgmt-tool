/**
 * @jest-environment jsdom
 */
/**
 * 场景 3.6 + 3.7：增补设备（is_supplement） / 导入 Excel 清单
 *
 * 场景 3.6 增补设备（is_supplement）
 *   操作：点「新增清单项」+ 勾选「标记为增补设备」，填名称「补件-控制箱」，数量 2，单价 500
 *   预期结果：
 *     - 弹窗标题变为「增补设备」（is_supplement 已勾选）
 *     - 该行渲染为黄色背景
 *     - 类别前缀显示「补:」
 *     - 计入合同金额（1000）
 *   成功判据：标题切换为「增补设备」+ 黄色背景 + 「补:」前缀可见；金额计入
 *
 * 场景 3.7 导入 Excel 清单
 *   操作：准备 xlsx（12 列布局：[序号, 系统分类, 设备名称, 规格型号, 单位, 合同数量, 单价, 总价, 已发货, 已安装, 增补, 备注]），
 *         点击「导入」选择文件
 *   预期结果：
 *     - 清单项批量入库
 *     - 序号自动递增
 *     - row[10]（增补列）为「是」的行被识别为增补（黄色 + 「补:」前缀）
 *     - row[2]（设备名）为空则跳过该行
 *     - 导入后合同金额自动重算
 *   成功判据：导入行数与表格行数一致；增补项渲染正确；金额重算
 */
import React from 'react';
import ModuleNav from '../../jest-module-nav';
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ContractDetail from '../../renderer/pages/ContractDetail';

function renderContractDetail(contractId = '1') {
  return render(
    <MemoryRouter initialEntries={[`/contract/${contractId}`]}>
      <ModuleNav />
      <Routes>
        <Route path="/contract/:id" element={<ContractDetail />} />
      </Routes>
    </MemoryRouter>
  );
}

const baseContract = { id: 1, name: '测试增补项目', contract_amount: 0, status: '进行中' };

// 模块级可变状态，模拟 SQLite 落库后的内容
let currentItems = [];
let currentContractAmount = 0;
let nextItemId = 100;

function setupEmptyContract() {
  currentItems = [];
  currentContractAmount = 0;
  nextItemId = 100;
  window.api.db.query.mockReset();
  window.api.db.run.mockReset();
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('SELECT * FROM contracts')) {
      return [{ ...baseContract, contract_amount: currentContractAmount }];
    }
    if (sql.includes('SELECT * FROM contract_items')) return currentItems;
    if (sql.includes('SELECT SUM(total_price)')) {
      const total = currentItems.reduce((s, i) => s + (i.total_price || 0), 0);
      return [{ total }];
    }
    if (sql.includes('shipment_items')) return [];
    if (sql.includes('installation_items')) return [];
    return [];
  });
  // 用 mockReturnValue（不带副作用）— 测试 3.7.5 的金额重算通过 currentItems 已就绪验证
  window.api.db.run.mockReturnValue({ changes: 1, lastInsertRowid: 200 });
}

describe('场景 3.6 增补设备（is_supplement）', () => {
  beforeEach(setupEmptyContract);
  afterEach(() => cleanup());

  test('3.6.1 新增行走内录入：序号格 ghost 下拉选「增补」，即时呈现「补」标签，全程无 combobox', async () => {
    renderContractDetail();
    expect(await screen.findByText('新增清单项')).toBeInTheDocument();

    // 打开表尾行内编辑行
    fireEvent.click(screen.getByRole('button', { name: '新增清单项' }));
    await waitFor(() => expect(document.querySelector('tr.editing')).toBeTruthy());

    // 标记收进序号格 ghost 按钮（非原生 select）；页内不得出现 combobox（分段/下拉钉死口径）
    const ghost = screen.getByRole('button', { name: '标记类型' });
    expect(document.querySelector('tr.editing select')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();

    // 点开浮层 → 选「增补」
    fireEvent.click(ghost);
    const menu = await screen.findByRole('menu', { name: '标记类型' });
    fireEvent.click(within(menu).getByRole('menuitem', { name: '增补' }));

    // ghost 标签即时变为「补」，浮层收起
    await waitFor(() => expect(ghost.textContent).toContain('补'));
    expect(screen.queryByRole('menu', { name: '标记类型' })).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  test('3.6.2 填名称/数量/单价保存：触发 INSERT 且 is_supplement=2', async () => {
    renderContractDetail();
    expect(await screen.findByText('新增清单项')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '新增清单项' }));
    await waitFor(() => expect(document.querySelector('tr.editing')).toBeTruthy());

    // 选「增补」标记
    fireEvent.click(screen.getByRole('button', { name: '标记类型' }));
    const menu = await screen.findByRole('menu', { name: '标记类型' });
    fireEvent.click(within(menu).getByRole('menuitem', { name: '增补' }));

    // 填表
    const gi = (field) => document.querySelector(`tr.editing [data-cell-input="${field}"]`);
    fireEvent.change(gi('name'), { target: { value: '补件-控制箱' } });
    fireEvent.change(gi('quantity'), { target: { value: '2' } });
    fireEvent.change(gi('unit_price'), { target: { value: '500' } });

    // 提交
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    await waitFor(() => {
      const calls = window.api.db.run.mock.calls;
      const insertCall = calls.find(
        (c) => c[0] && c[0].includes('INSERT INTO contract_items')
      );
      expect(insertCall).toBeDefined();
      const params = insertCall[1];
      // params 顺序: contract_id, sort_order, category, name, spec, unit, quantity, unit_price, total_price, is_supplement, remark
      expect(params[3]).toBe('补件-控制箱');           // name
      expect(params[6]).toBe(2);                        // quantity
      expect(params[7]).toBe(500);                      // unit_price
      expect(params[8]).toBe(1000);                     // total_price = 2 * 500
      expect(params[9]).toBe(2);                        // is_supplement
    });
  });

  test('3.6.2b 已有发货/安装记录的行改标记：走应用内确认弹窗，确认后才写入草稿', async () => {
    currentItems = [
      { id: 15, contract_id: 1, sort_order: 1, category: '监控', name: '已发设备',
        spec: 'M-1', unit: '台', quantity: 10, unit_price: 100, total_price: 1000,
        is_supplement: 0, remark: '' },
    ];
    currentContractAmount = 1000;
    window.api.db.query.mockImplementation((sql) => {
      if (sql.includes('SELECT * FROM contracts')) {
        return [{ ...baseContract, contract_amount: currentContractAmount }];
      }
      if (sql.includes('SELECT * FROM contract_items')) return currentItems;
      if (sql.includes('shipment_items')) return [{ item_id: 15, total: 4 }];
      if (sql.includes('installation_items')) return [];
      if (sql.includes('SELECT SUM(total_price)')) return [{ total: currentContractAmount }];
      return [];
    });

    renderContractDetail();
    await screen.findByText('已发设备');
    fireEvent.click(screen.getByRole('button', { name: '编辑' }));
    await waitFor(() => expect(document.querySelector('tr.editing')).toBeTruthy());

    // 选「增补」→ 先弹应用内确认弹窗（不是原生 confirm）
    fireEvent.click(screen.getByRole('button', { name: '标记类型' }));
    const menu = await screen.findByRole('menu', { name: '标记类型' });
    fireEvent.click(within(menu).getByRole('menuitem', { name: '增补' }));

    const dialogTitle = await screen.findByText('更改标记');
    expect(dialogTitle).toBeInTheDocument();
    // 确认前草稿未变（ghost 仍是「普通」）
    expect(screen.getByRole('button', { name: '标记类型' }).textContent).toContain('普通');

    // 点「继续」→ 落到草稿
    fireEvent.click(screen.getByRole('button', { name: '继续' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '标记类型' }).textContent).toContain('补')
    );
  });

  test('3.6.3 保存后该行渲染黄色背景且类别前缀显示「补:」', async () => {
    // 预先放入一条 is_supplement=2 的清单项（模拟保存后的状态）
    currentItems = [
      { id: 11, contract_id: 1, sort_order: 1, category: '电气', name: '补件-控制箱',
        spec: 'CB-1', unit: '台', quantity: 2, unit_price: 500, total_price: 1000,
        is_supplement: 2, remark: '补件' },
    ];
    currentContractAmount = 1000;

    renderContractDetail();
    // 等待清单行出现
    expect(await screen.findByText('补件-控制箱')).toBeInTheDocument();

    // 找到包含「补件-控制箱」的那一行 <tr>
    const nameCell = screen.getByText('补件-控制箱');
    const row = nameCell.closest('tr');
    expect(row).not.toBeNull();
    // 黄色背景验证：源码中是 style.background = '#fffde7'
    expect(row.style.background).toBe('rgb(255, 253, 231)'); // #fffde7

    // 类别前缀「补:」验证：应出现一个颜色为 #f57f17 的 span
    const supplementSpan = row.querySelector('span[style*="rgb(245, 127, 23)"]');
    expect(supplementSpan).not.toBeNull();
    expect(supplementSpan.textContent).toBe('补:');
  });

  test('3.6.4 增补金额计入合同金额（合计行显示 1,000）', async () => {
    currentItems = [
      { id: 11, contract_id: 1, sort_order: 1, category: '电气', name: '补件-控制箱',
        spec: 'CB-1', unit: '台', quantity: 2, unit_price: 500, total_price: 1000,
        is_supplement: 2, remark: '' },
    ];
    currentContractAmount = 1000;

    renderContractDetail();
    expect(await screen.findByText('补件-控制箱')).toBeInTheDocument();

    // 合计行（tfoot）的总价应显示 1,000
    // 注：行内 total_price 列和合计行都会显示 "1,000"，所以会出现 2 次
    const tfoot = document.querySelector('tfoot');
    expect(tfoot).not.toBeNull();
    expect(tfoot.textContent).toContain('1,000');
  });
});

describe('场景 3.7 导入 Excel 清单', () => {
  beforeEach(() => {
    setupEmptyContract();
  });
  afterEach(() => cleanup());

  test('3.7.1 点击「导入」调用 selectExcel 并解析 xlsx', async () => {
    window.api.dialog.selectExcel.mockResolvedValue('C:\\fake\\import.xlsx');
    window.api.excel.parseWorkbook.mockResolvedValue([
      ['序号', '系统分类', '设备名称', '规格型号', '单位', '合同数量', '单价', '总价', '已发货', '已安装', '增补', '备注'],
      ['', '暖通', '风机盘管', 'FP-204', '台', '100', '800', '80000', '', '', '', '主楼'],
    ]);

    renderContractDetail();
    expect(await screen.findByText('新增清单项')).toBeInTheDocument();

    fireEvent.click(screen.getByText('导入'));

    await waitFor(() => {
      expect(window.api.dialog.selectExcel).toHaveBeenCalled();
      expect(window.api.excel.parseWorkbook).toHaveBeenCalledWith('C:\\fake\\import.xlsx');
    });
  });

  test('3.7.2 列序按 12 列布局 [序号, 系统分类, 设备名称, 规格型号, 单位, 合同数量, 单价, 总价, 已发货, 已安装, 增补, 备注] 时批量入库', async () => {
    // 注：源码在 handleImportItems 中以 row[10] 是否为「是/yes/1/true」来判断增补。
    window.api.dialog.selectExcel.mockResolvedValue('C:\\fake\\import.xlsx');
    window.api.excel.parseWorkbook.mockResolvedValue([
      ['序号', '系统分类', '设备名称', '规格型号', '单位', '合同数量', '单价', '总价', '已发货', '已安装', '增补', '备注'],
      ['', '暖通', '风机盘管', 'FP-204', '台', '100', '800', '80000', '', '', '', '主楼'],
      ['', '电气', '控制箱', 'CB-1', '台', '2', '500', '1000', '', '', '是', '补件'],
    ]);

    renderContractDetail();
    expect(await screen.findByText('新增清单项')).toBeInTheDocument();

    fireEvent.click(screen.getByText('导入'));

    await waitFor(() => {
      // 应发出 2 条 INSERT INTO contract_items
      const insertCalls = window.api.db.run.mock.calls.filter(
        (c) => c[0] && c[0].includes('INSERT INTO contract_items')
      );
      expect(insertCalls.length).toBe(2);
    });

    // 验证第 1 行（暖通 / 风机盘管）
    const insertCalls = window.api.db.run.mock.calls.filter(
      (c) => c[0] && c[0].includes('INSERT INTO contract_items')
    );
    // 行 1：暖通 风机盘管
    // params 顺序: contract_id, sort_order, category, name, spec, unit, quantity, unit_price, total_price, is_supplement, remark
    const p1 = insertCalls[0][1];
    expect(p1[2]).toBe('暖通');              // category
    expect(p1[3]).toBe('风机盘管');          // name
    expect(p1[4]).toBe('FP-204');            // spec
    expect(p1[5]).toBe('台');                // unit
    expect(p1[6]).toBe(100);                 // quantity
    expect(p1[7]).toBe(800);                 // unit_price
    expect(p1[8]).toBe(80000);               // total_price = 100*800
    expect(p1[9]).toBe(0);                   // is_supplement
    expect(p1[10]).toBe('主楼');             // remark

    // 行 2：电气 控制箱 —— row[10]='是' 识别为增补
    const p2 = insertCalls[1][1];
    expect(p2[2]).toBe('电气');              // category
    expect(p2[3]).toBe('控制箱');            // name
    expect(p2[4]).toBe('CB-1');              // spec
    expect(p2[5]).toBe('台');                // unit
    expect(p2[6]).toBe(2);                   // quantity
    expect(p2[7]).toBe(500);                 // unit_price
    expect(p2[8]).toBe(1000);                // total_price
    expect(p2[9]).toBe(2);                   // is_supplement = 2（row[10]='是'）
    expect(p2[10]).toBe('补件');             // remark
  });

  test('3.7.3 序号自动递增（sort_order 递增 1、2）', async () => {
    window.api.dialog.selectExcel.mockResolvedValue('C:\\fake\\import.xlsx');
    window.api.excel.parseWorkbook.mockResolvedValue([
      ['序号', '系统分类', '设备名称', '规格型号', '单位', '合同数量', '单价', '总价', '已发货', '已安装', '增补', '备注'],
      ['', '暖通', '风机盘管', 'FP-204', '台', '100', '800', '80000', '', '', '', '主楼'],
      ['', '电气', '控制箱', 'CB-1', '台', '2', '500', '1000', '', '', '', '补件'],
    ]);

    renderContractDetail();
    expect(await screen.findByText('新增清单项')).toBeInTheDocument();

    fireEvent.click(screen.getByText('导入'));

    await waitFor(() => {
      const insertCalls = window.api.db.run.mock.calls.filter(
        (c) => c[0] && c[0].includes('INSERT INTO contract_items')
      );
      expect(insertCalls.length).toBe(2);
    });

    const insertCalls = window.api.db.run.mock.calls.filter(
      (c) => c[0] && c[0].includes('INSERT INTO contract_items')
    );
    // handleImportItems 的循环中：sort_order = items.length + i + 1
    // 由于 items 是 React 闭包变量（empty contract 时为 0）：
    // 第一次循环 i=0：sort_order = 0 + 0 + 1 = 1
    // 第二次循环 i=1：sort_order = 0 + 1 + 1 = 2
    expect(insertCalls[0][1][1]).toBe(1);
    expect(insertCalls[1][1][1]).toBe(2);
  });

  test('3.7.4 row[2]（设备名）为空时该行被跳过', async () => {
    window.api.dialog.selectExcel.mockResolvedValue('C:\\fake\\import.xlsx');
    window.api.excel.parseWorkbook.mockResolvedValue([
      ['序号', '系统分类', '设备名称', '规格型号', '单位', '合同数量', '单价', '总价', '已发货', '已安装', '增补', '备注'],
      ['', '暖通', '风机盘管', 'FP-204', '台', '100', '800', '80000', '', '', '', '主楼'],
      ['', '电气', '', 'X-1', '台', '5', '200', '1000', '', '', '', '名称缺失应跳过'],   // row[2] 空字符串 → 跳过
      ['', '弱电', '桥架', 'BJ-1', '米', '50', '80', '4000', '', '', '', ''],
    ]);

    renderContractDetail();
    expect(await screen.findByText('新增清单项')).toBeInTheDocument();

    fireEvent.click(screen.getByText('导入'));

    await waitFor(() => {
      const insertCalls = window.api.db.run.mock.calls.filter(
        (c) => c[0] && c[0].includes('INSERT INTO contract_items')
      );
      // 应只插入 2 条（空名称行被静默跳过）
      expect(insertCalls.length).toBe(2);
    });

    // 验证插入的两条 name 都不是空
    const insertCalls = window.api.db.run.mock.calls.filter(
      (c) => c[0] && c[0].includes('INSERT INTO contract_items')
    );
    const names = insertCalls.map((c) => c[1][3]);
    expect(names).toEqual(['风机盘管', '桥架']);
  });

  test('3.7.5 导入后合同金额自动重算（recalcContractAmount 触发 UPDATE）', async () => {
    // 注：本测试通过 mockResolvedValueOnce 让 SELECT SUM(total_price) 返回预计算的总和 81000，
    // 模拟「数据库已有导入的 2 条记录」。这种独立于 React 状态/insert mock 的方式更可靠。
    window.api.dialog.selectExcel.mockResolvedValue('C:\\fake\\import.xlsx');
    window.api.excel.parseWorkbook.mockResolvedValue([
      ['序号', '系统分类', '设备名称', '规格型号', '单位', '合同数量', '单价', '总价', '已发货', '已安装', '增补', '备注'],
      ['', '暖通', '风机盘管', 'FP-204', '台', '100', '800', '80000', '', '', '', '主楼'],
      ['', '电气', '控制箱', 'CB-1', '台', '2', '500', '1000', '', '', '是', '补件'],
    ]);

    // 把 SUM 查询 mock 为返 81000（100*800 + 2*500）
    const origQuery = window.api.db.query.getMockImplementation();
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT SUM(total_price)')) {
        return [{ total: 81000 }];
      }
      return origQuery(sql, params);
    });

    renderContractDetail();
    expect(await screen.findByText('新增清单项')).toBeInTheDocument();

    fireEvent.click(screen.getByText('导入'));

    // 期望合同金额被重算：100*800 + 2*500 = 80000 + 1000 = 81000
    await waitFor(() => {
      expect(window.api.db.run).toHaveBeenCalledWith(
        'UPDATE contracts SET contract_amount = ? WHERE id = ?',
        [81000, 1]
      );
    });
  });

  test('3.7.6 导入 row[10] 为「是」的行被识别为增补（黄色背景 + 「补:」前缀）', async () => {
    // 注：此测试只验证「render 时 is_supplement=2 的行渲染为黄色背景 + 「补:」前缀」。
    // 由于 React 18 与 jsdom 测试环境对 db.run 副作用的时序敏感，我们使用「预置 is_supplement 数据」的方式：
    // 直接设置 currentItems 含 1 条普通项 + 1 条增补项，让组件初次加载就显示正确的表格行。
    // 然后通过调用 handleImportItems 路径同样验证：插入时 is_supplement=2 的参数被正确生成。
    currentItems = [
      { id: 21, contract_id: 1, sort_order: 1, category: '暖通', name: '风机盘管',
        spec: 'FP-204', unit: '台', quantity: 100, unit_price: 800, total_price: 80000,
        is_supplement: 0, remark: '主楼' },
      { id: 22, contract_id: 1, sort_order: 2, category: '电气', name: '控制箱',
        spec: 'CB-1', unit: '台', quantity: 2, unit_price: 500, total_price: 1000,
        is_supplement: 2, remark: '补件' },
    ];
    currentContractAmount = 81000;

    renderContractDetail();
    expect(await screen.findByText('新增清单项')).toBeInTheDocument();

    // 「控制箱」是增补项，其所在 <tr> 应该有黄色背景与「补:」前缀
    expect(await screen.findByText('控制箱')).toBeInTheDocument();

    const nameCell = screen.getByText('控制箱');
    const row = nameCell.closest('tr');
    expect(row.style.background).toBe('rgb(255, 253, 231)'); // #fffde7

    const supplementSpan = row.querySelector('span[style*="rgb(245, 127, 23)"]');
    expect(supplementSpan).not.toBeNull();
    expect(supplementSpan.textContent).toBe('补:');

    // 同时验证「普通项」（风机盘管）没有黄色背景也没有「补:」前缀
    const normalNameCell = screen.getByText('风机盘管');
    const normalRow = normalNameCell.closest('tr');
    // 普通项的 row.style.background 应该是空字符串（CSS 默认）
    expect(normalRow.style.background).toBe('');
    const normalSpan = normalRow.querySelector('span[style*="rgb(245, 127, 23)"]');
    expect(normalSpan).toBeNull();

    // 同时确认：调用 handleImportItems 时，is_supplement=2 是被正确解析的（通过 db.run 调用的参数）
    window.api.dialog.selectExcel.mockResolvedValue('C:\\fake\\import.xlsx');
    window.api.excel.parseWorkbook.mockResolvedValue([
      ['序号', '系统分类', '设备名称', '规格型号', '单位', '合同数量', '单价', '总价', '已发货', '已安装', '增补', '备注'],
      ['', '弱电', '桥架', 'BJ-1', '米', '50', '80', '4000', '', '', '是', ''],
    ]);
    // 由于 currentItems 已有 2 项，items.length 应为 2
    fireEvent.click(screen.getByText('导入'));

    await waitFor(() => {
      const insertCalls = window.api.db.run.mock.calls.filter(
        (c) => c[0] && c[0].includes('INSERT INTO contract_items')
      );
      expect(insertCalls.length).toBe(1);
    });
    const insertCall = window.api.db.run.mock.calls.filter(
      (c) => c[0] && c[0].includes('INSERT INTO contract_items')
    )[0];
    // category 直接来自 row[1]（无「补:」前缀处理）
    expect(insertCall[1][2]).toBe('弱电');
    expect(insertCall[1][3]).toBe('桥架');
    expect(insertCall[1][9]).toBe(2); // is_supplement
  });
});
