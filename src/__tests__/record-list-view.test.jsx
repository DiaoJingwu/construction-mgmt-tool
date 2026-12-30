/**
 * @jest-environment jsdom
 *
 * 记录列表验收用例 —— 2026-12-12 界面改版
 *
 * 覆盖本轮的目标：
 *   1. 发货 / 安装 / 外协记录用通用表格（DataTable）展示，每行一条记录；
 *   2. 列宽按比例（colgroup 百分比 + table-layout: fixed），容器伸缩不溢出；
 *   3. 长文本（尤其备注）省略号截断，悬停浮层显示完整内容；
 *   4. 行内图片可点击进入大图预览；预览是原生 dialog（top layer），不会被弹窗盖住；
 *   5. 附件不在列表里显示（附件列下线），改在只读抽屉里看：
 *      点文件名查看 + 勾选后「批量下载」（打包 zip）；上传入口在新增/编辑弹窗里。
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import ShipmentsTab from '../../renderer/components/ShipmentsTab';
import InstallationsTab from '../../renderer/components/InstallationsTab';
import OutsourceTab from '../../renderer/components/OutsourceTab';
import ShipmentFormPage from '../../renderer/pages/forms/ShipmentFormPage';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const CSS = fs.readFileSync(path.join(ROOT, 'renderer', 'styles', 'global.css'), 'utf-8');

/** 去掉注释后按规则块切分（与 modal-action-bar.test.jsx 同法）。 */
function parseRules(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  clean.split('}').forEach((chunk) => {
    const i = chunk.indexOf('{');
    if (i < 0) return;
    const selector = chunk.slice(0, i).trim();
    if (!selector) return;
    const decls = {};
    chunk.slice(i + 1).split(';').forEach((d) => {
      const j = d.indexOf(':');
      if (j < 0) return;
      decls[d.slice(0, j).trim()] = d.slice(j + 1).trim();
    });
    rules.push({ selector, decls });
  });
  return rules;
}

const RULES = parseRules(CSS);
function rule(selector) {
  const hit = RULES.find((r) => r.selector === selector);
  return hit ? hit.decls : {};
}

const mockItems = [
  { id: 1, name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 325, total_price: 3250 },
];

const LONG_REMARK = '首批到货说明：外包装有破损，配件缺失两件，已现场与供货方电话确认并登记';

const mockShipments = [
  { id: 1, contract_id: 1, record_date: '2026-01-15', customer_confirmed: 1, remark: LONG_REMARK, created_at: '2026-01-15 10:00' },
  { id: 2, contract_id: 1, record_date: '2026-03-15', customer_confirmed: 0, remark: '', created_at: '2026-03-15 14:00' },
];

const mockShipmentItems = {
  1: [{ id: 1, item_id: 1, quantity: 5, name: '枪机', spec: 'DS-2CD', unit: '台', contract_qty: 10, cumulative: 5 }],
  2: [{ id: 2, item_id: 1, quantity: 3, name: '枪机', spec: 'DS-2CD', unit: '台', contract_qty: 10, cumulative: 3 }],
};

const mockAttachments = {
  1: [
    { id: 11, source_type: 'shipment', source_id: 1, file_type: 'image', file_path: 'files/photo.jpg', original_name: '现场照片.jpg' },
    { id: 12, source_type: 'shipment', source_id: 1, file_type: 'pdf', file_path: 'files/confirm.pdf', original_name: '到货确认单.pdf' },
  ],
  2: [],
};

function mockShipmentQueries() {
  window.api.db.query.mockReset();
  window.api.db.query.mockImplementation((sql, params) => {
    if (sql.includes('SELECT * FROM shipments WHERE')) return mockShipments;
    if (sql.includes('FROM shipment_items si')) return mockShipmentItems[params?.[0]] || [];
    if (sql.includes('FROM attachments')) return mockAttachments[params?.[0]] || [];
    if (sql.includes('shipment_express')) return [];
    if (sql.includes('contact_phone')) return [{ contact_phone: '13800001234' }];
    return [];
  });
}

describe('记录列表 · 表格化', () => {
  beforeEach(() => {
    window.api.file.readFile.mockReset();
    window.api.file.readFile.mockResolvedValue({ data: 'AAAA', ext: '.jpg' });
    window.api.file.selectFiles.mockReset();
    window.api.file.importFiles.mockClear();
    window.api.file.downloadAttachment.mockClear();
    window.api.file.downloadToDirectory.mockClear();
    global.resetWriteMocks();
  });

  test('发货记录以表格展示，每行一条记录，不再是单据卡片', async () => {
    mockShipmentQueries();
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);

    const table = await screen.findByTestId('shipment-table');
    expect(table.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(
      Array.from(table.querySelectorAll('tbody tr')).map((tr) => tr.getAttribute('data-record-id'))
    ).toEqual(['1', '2']);
    // 表头：关键字段列都在；数量列与附件列已下线
    const headers = Array.from(table.querySelectorAll('thead th')).map((th) => th.textContent);
    expect(headers).toEqual(expect.arrayContaining(['日期', '备注', '设备明细', '运单', '图片', '状态', '操作']));
    expect(headers).not.toContain('数量');
    expect(headers).not.toContain('附件');
    // 旧的单据卡片不再出现
    expect(document.querySelector('.record-card')).toBeNull();
  });

  test('安装记录以表格展示', async () => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('SELECT * FROM installations WHERE')) {
        return [
          { id: 1, contract_id: 1, record_date: '2026-02-20', customer_confirmed: 1, remark: '一期', created_at: '2026-02-20 10:00' },
          { id: 2, contract_id: 1, record_date: '2026-04-10', customer_confirmed: 0, remark: '', created_at: '2026-04-10 14:00' },
        ];
      }
      if (sql.includes('FROM installation_items ii')) return [];
      if (sql.includes('FROM attachments')) return [];
      return [];
    });

    render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    const table = await screen.findByTestId('installation-table');
    expect(table.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(document.querySelector('.record-card')).toBeNull();
  });

  test('外协记录以表格展示', async () => {
    window.api.db.query.mockReset();
    window.api.db.query.mockImplementation((sql, params) => {
      if (sql.includes('FROM outsource_orders')) {
        return [
          { id: 1, contract_id: 1, outsourcer: '华润安装', order_date: '2026-03-01', remark: '', total_amount: 8500, is_settled: 0, created_at: '' },
        ];
      }
      if (sql.includes('outsource_items WHERE')) return [];
      if (sql.includes('FROM attachments')) return [];
      return [];
    });

    render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
    const table = await screen.findByTestId('outsource-table');
    expect(table.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(document.querySelector('.record-card')).toBeNull();
  });

  test('列宽按比例设置（百分比、合计 100%），表格布局固定', async () => {
    mockShipmentQueries();
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    const table = await screen.findByTestId('shipment-table');

    const widths = Array.from(table.querySelectorAll('colgroup col')).map((c) => c.style.width);
    expect(widths.length).toBeGreaterThan(3);
    expect(widths.every((w) => /^[\d.]+%$/.test(w))).toBe(true);
    const sum = widths.reduce((s, w) => s + parseFloat(w), 0);
    expect(sum).toBeCloseTo(100);

    // 样式契约：固定列宽 + 单行省略号 + 统一行高
    expect(rule('.datatable')['table-layout']).toBe('fixed');
    expect(rule('.datatable .cell-text')['text-overflow']).toBe('ellipsis');
    expect(rule('.datatable .cell-text')['white-space']).toBe('nowrap');
    expect(rule('.datatable .cell-text')['overflow']).toBe('hidden');
    expect(rule('.datatable td')['height']).toBe('44px');
  });

  test('长文本（备注）以省略号截断，悬停浮层显示完整内容', async () => {
    mockShipmentQueries();
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    const cell = await screen.findByText(LONG_REMARK);
    expect(cell.className).toContain('cell-text');

    fireEvent.mouseEnter(cell);
    const tip = await screen.findByRole('tooltip');
    expect(tip).toHaveTextContent(LONG_REMARK);

    fireEvent.mouseLeave(cell);
    await waitFor(() => expect(screen.queryByRole('tooltip')).not.toBeInTheDocument());
  });

  test('行内图片可点击进入大图预览，预览是原生 dialog（top layer，不会被弹窗盖住）', async () => {
    mockShipmentQueries();
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    await screen.findByTestId('shipment-table');

    const thumb = document.querySelector('.record-thumb');
    expect(thumb).toBeTruthy();
    fireEvent.click(thumb);

    const viewer = document.querySelector('.image-viewer-overlay');
    expect(viewer).toBeTruthy();
    expect(viewer.tagName).toBe('DIALOG');
    expect(viewer.hasAttribute('open')).toBe(true);
  });

  test('列表没有附件列；新增走整页表单且只保留图片上传区（附件入口已下线）', async () => {
    mockShipmentQueries();
    const onOpenForm = jest.fn();
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} onOpenForm={onOpenForm} />);
    await screen.findByTestId('shipment-table');

    // 列表里没有行内附件区
    expect(document.querySelector('.record-attachments')).toBeNull();
    expect(screen.queryByLabelText('上传附件')).toBeNull();

    // 需求③：「新增」跳整页表单路由，Tab 内不再挂弹窗
    fireEvent.click(screen.getByText(/^新增$/));
    expect(onOpenForm).toHaveBeenCalled();
    expect(screen.queryByText(/发货录入/)).not.toBeInTheDocument();

    // 整页表单里有图片拖拽上传区（**只有图片**）
    cleanup();
    mockShipmentQueries();
    render(<ShipmentFormPage contractId={1} items={mockItems} onExit={() => {}} />);
    await screen.findByText(/发货录入/);
    expect(screen.getByTestId('shipment-image-drop-zone')).toBeInTheDocument();
    expect(screen.queryByTestId('shipment-file-drop-zone')).toBeNull();
  });

  test('抽屉里附件区已下线（发货模块只保留图片区）', async () => {
    mockShipmentQueries();
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    const table = await screen.findByTestId('shipment-table');

    fireEvent.click(table.querySelectorAll('tbody tr')[0]);
    const drawer = await screen.findByText(/发货详情/);
    const panel = drawer.closest('.record-drawer-panel');

    // ⚠️ 第 5 轮：抽屉里的附件区整体下线
    expect(within(panel).queryByText('附件')).toBeNull();
    expect(within(panel).queryByText('到货确认单.pdf')).toBeNull();
    expect(within(panel).queryByRole('button', { name: '查看 到货确认单.pdf' })).toBeNull();
    expect(within(panel).queryByLabelText('上传附件')).toBeNull();
    // 图片区保留；需求③起图片区标题行有「批量下载」文字按钮
    expect(within(panel).getByText('图片')).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: '批量下载' })).toBeInTheDocument();
  });

  test('抽屉批量下载只管图片：无附件勾选，点击原文件直落（不打包 zip）', async () => {
    mockShipmentQueries();
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    const table = await screen.findByTestId('shipment-table');

    fireEvent.click(table.querySelectorAll('tbody tr')[0]);
    const drawer = await screen.findByText(/发货详情/);
    const panel = drawer.closest('.record-drawer-panel');

    // 附件勾选区仍不存在（附件区整体下线）
    expect(within(panel).queryByText(/附件打包/)).toBeNull();
    expect(document.querySelector('.record-attachments')).toBeNull();

    // 图片区「批量下载」= file:downloadToDirectory 通道，原文件直落、不打包
    const dlBtn = within(panel).getByRole('button', { name: '批量下载' });
    fireEvent.click(dlBtn);
    await waitFor(() => expect(window.api.file.downloadToDirectory).toHaveBeenCalled());
    const payload = window.api.file.downloadToDirectory.mock.calls[0][0];
    expect(payload.entries).toEqual([{ filePath: 'files/photo.jpg', name: '现场照片.jpg' }]);
  });

describe('记录详情 · 只读抽屉（取代旧详情弹窗）', () => {
  beforeEach(() => {
    window.api.file.readFile.mockReset();
    window.api.file.readFile.mockResolvedValue({ data: 'AAAA', ext: '.jpg' });
    window.api.file.selectFiles.mockReset();
    window.api.file.importFiles.mockClear();
    window.api.file.downloadAttachment.mockClear();
    window.api.file.downloadToDirectory.mockClear();
    global.resetWriteMocks();
  });

  test('发货抽屉展示单条记录的全部内容（明细 / 图片；附件区已下线）', async () => {
    mockShipmentQueries();
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    const table = await screen.findByTestId('shipment-table');

    fireEvent.click(table.querySelectorAll('tbody tr')[0]);
    const drawer = await screen.findByText(/发货详情/);
    const panel = drawer.closest('.record-drawer-panel');

    // 明细表：设备 / 规格 / 合同量 / 累计已发 / 本次
    expect(within(panel).getByText('枪机')).toBeInTheDocument();
    expect(within(panel).getByText('DS-2CD')).toBeInTheDocument();
    expect(within(panel).getAllByText('10').length).toBeGreaterThanOrEqual(1);
    // 图片：缩略图走 readFile 读成 base64
    const img = await within(panel).findByAltText('现场照片.jpg');
    expect(img.getAttribute('src')).toBe('data:image/jpg;base64,AAAA');
    // ⚠️ 附件区已下线：抽屉里没有附件列表、没有查看 / 下载入口
    expect(within(panel).queryByRole('button', { name: '查看 到货确认单.pdf' })).toBeNull();
    expect(within(panel).queryByLabelText('下载 到货确认单.pdf')).toBeNull();
    expect(within(panel).queryByText('附件')).toBeNull();
    // 确认单区已收敛到验收上传工作台，抽屉里不再有
    expect(within(panel).queryByText(/客户确认单/)).toBeNull();
    expect(within(panel).queryByText(/上传 PDF 确认/)).toBeNull();
  });

  test('抽屉是只读的：没有编辑 / 删除 / 上传入口', async () => {
    mockShipmentQueries();
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    const table = await screen.findByTestId('shipment-table');

    fireEvent.click(table.querySelectorAll('tbody tr')[0]);
    const drawer = await screen.findByText(/发货详情/);
    const panel = drawer.closest('.record-drawer-panel');

    expect(within(panel).queryByText('编辑')).toBeNull();
    expect(within(panel).queryByText('删除')).toBeNull();
    expect(within(panel).queryByLabelText('上传附件')).toBeNull();
    expect(within(panel).queryByText(/拖拽图片到此处或点击上传/)).toBeNull();
  });
});


describe('记录详情 · 只读抽屉（续：旧详情弹窗覆盖的行为迁到抽屉）', () => {
  beforeEach(() => {
    window.api.file.readFile.mockReset();
    window.api.file.readFile.mockResolvedValue({ data: 'AAAA', ext: '.jpg' });
    window.api.file.selectFiles.mockReset();
    window.api.file.importFiles.mockClear();
    window.api.file.downloadAttachment.mockClear();
    window.api.file.downloadToDirectory.mockClear();
    global.resetWriteMocks();
  });

  test('发货抽屉展示基本信息（发货日期 / 到货日期 / 进场日期 / 确认状态）', async () => {
    mockShipmentQueries();
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    const table = await screen.findByTestId('shipment-table');

    fireEvent.click(table.querySelectorAll('tbody tr')[0]);
    const panel = (await screen.findByText(/发货详情/)).closest('.record-drawer-panel');

    expect(within(panel).getByText('发货日期')).toBeInTheDocument();
    expect(within(panel).getByText('到货日期')).toBeInTheDocument();
    expect(within(panel).getByText('进场日期')).toBeInTheDocument();
    expect(within(panel).getByText('确认状态')).toBeInTheDocument();
    // 未回填的日期显示占位
    expect(within(panel).getAllByText('-').length).toBeGreaterThanOrEqual(2);
  });

  test('发货抽屉展示快递与物流段（已回填运单 / 未回填空态）', async () => {
    mockShipmentQueries();
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    const table = await screen.findByTestId('shipment-table');

    fireEvent.click(table.querySelectorAll('tbody tr')[0]);
    const panel = (await screen.findByText(/发货详情/)).closest('.record-drawer-panel');

    expect(within(panel).getByText(/快递与物流/)).toBeInTheDocument();
    // 默认没有运单 → 空态提示
    expect(within(panel).getByText('未回填快递单号')).toBeInTheDocument();
  });

  test('发货抽屉底部只有一个「关闭」按钮，没有编辑 / 删除 / 上传', async () => {
    mockShipmentQueries();
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
    const table = await screen.findByTestId('shipment-table');

    fireEvent.click(table.querySelectorAll('tbody tr')[0]);
    const panel = (await screen.findByText(/发货详情/)).closest('.record-drawer-panel');

    const buttons = within(panel).queryAllByRole('button');
    // 关闭 + 每个附件的下载按钮（2 个附件各 1 个下载按钮）
    expect(within(panel).getByText('关闭')).toBeInTheDocument();
    expect(within(panel).queryByText('编辑')).toBeNull();
    expect(within(panel).queryByText('删除')).toBeNull();
    expect(within(panel).queryByLabelText('上传附件')).toBeNull();
    expect(buttons.length).toBeGreaterThanOrEqual(1);
  });

  test('归档项目：操作列没有编辑 / 删除，点行仍可只读打开抽屉', async () => {
    mockShipmentQueries();
    render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} readOnly />);
    const table = await screen.findByTestId('shipment-table');

    const opsCell = table.querySelectorAll('tbody tr')[0].querySelectorAll('td');
    const ops = opsCell[opsCell.length - 1];
    expect(within(ops).queryByText('编辑')).toBeNull();
    expect(within(ops).queryByText('删除')).toBeNull();

    // 只读项目仍可查看详情
    fireEvent.click(table.querySelectorAll('tbody tr')[0]);
    const panel = (await screen.findByText(/发货详情/)).closest('.record-drawer-panel');
    expect(within(panel).getByText('枪机')).toBeInTheDocument();
  });
});

});
