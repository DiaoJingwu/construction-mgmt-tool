/**
 * @jest-environment jsdom
 *
 * 实机反馈第 5 轮界面改动 —— 专项回归
 *
 * 覆盖本轮 9 条要求里**新增或改掉**的行为：
 *   1. 发货 / 安装 / 外协：附件上传区与抽屉附件区下线（只保留图片）；
 *   2. 弹窗图片以缩略图方块显示，右上角小叉一点即移除（无二次确认），点缩略图放大预览；
 *   3. 验收三模块「上传确认单文件」：复选框 + 标题行红色「批量删除」（真删文件），「已有附件」下线；
 *   4. 关联记录列表：去掉「明细项数」，加「设备明细 / 金额 / 备注」，备注在状态前，「确定」不带「（已选 X 条）」；
 *   5. 外协记录列表去掉「明细」列；
 *   6. 窄窗口下发货记录的操作列按钮仍然可见可点；
 *   7. 抽屉里「合计金额」的数字与其他行对齐方式一致；
 *   8. 运单列不再有「X 个运单 ·」前缀；
 *   9. 设备明细列不再有「已装 X / 已发 N」小字。
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import ShipmentsTab from '../../renderer/components/ShipmentsTab';
import InstallationsTab from '../../renderer/components/InstallationsTab';
import OutsourceTab from '../../renderer/components/OutsourceTab';
import AcceptanceUploadModal from '../../renderer/components/AcceptanceUploadModal';
import RecordPickerModal from '../../renderer/components/RecordPickerModal';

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

/** 合并选择器（如「.a,\n.b」）按包含匹配取声明。 */
function ruleMatching(part) {
  const hit = RULES.find((r) => r.selector.includes(part));
  return hit ? hit.decls : {};
}

const mockItems = [
  { id: 1, name: '枪机', spec: 'DS-2CD', unit: '台', quantity: 10, unit_price: 325, total_price: 3250 },
];

const mockShipments = [
  { id: 1, contract_id: 1, record_date: '2026-01-15', customer_confirmed: 1, remark: '首批到货', created_at: '2026-01-15 10:00' },
];

const mockShipmentItems = {
  1: [{
    id: 1, item_id: 1, quantity: 5, name: '枪机', spec: 'DS-2CD', unit: '台',
    contract_qty: 10, cumulative: 5, cumulative_installed: 2, unit_price: 325,
  }],
};

const mockAttachments = {
  1: [
    { id: 11, source_type: 'shipment', source_id: 1, file_type: 'image', file_path: 'files/photo.jpg', original_name: '现场照片.jpg' },
    { id: 12, source_type: 'shipment', source_id: 1, file_type: 'pdf', file_path: 'files/confirm.pdf', original_name: '到货确认单.pdf' },
  ],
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

beforeEach(() => {
  global.resetWriteMocks();
  window.api.file.readFile.mockReset();
  window.api.file.readFile.mockResolvedValue({ data: 'AAAA', ext: '.jpg' });
  window.api.file.deleteFile.mockReset();
  window.api.file.deleteFile.mockResolvedValue(true);
  window.api.file.importFiles.mockClear();
  window.api.shell.openPath.mockClear();
});

// ---------------------------------------------------------------------------
// 需求 1：三个模块的附件区下线
// ---------------------------------------------------------------------------

test('需求1 · 发货弹窗没有附件上传区，抽屉里也没有附件区', async () => {
  mockShipmentQueries();
  render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
  await screen.findByTestId('shipment-table');

  // 新增弹窗：只有图片上传区
  fireEvent.click(screen.getByText(/记录发货/));
  await screen.findByText(/发货录入/);
  expect(screen.getByTestId('shipment-image-drop-zone')).toBeInTheDocument();
  expect(screen.queryByTestId('shipment-file-drop-zone')).toBeNull();
  expect(screen.queryByText('附件')).toBeNull();

  // 抽屉：附件区整体下线，只剩图片
  fireEvent.click(screen.getByRole('button', { name: '✕' }));
  const table = screen.getByTestId('shipment-table');
  fireEvent.click(table.querySelectorAll('tbody tr')[0]);
  const panel = (await screen.findByText(/发货详情/)).closest('.record-drawer-panel');
  expect(within(panel).queryByText('附件')).toBeNull();
  expect(within(panel).queryByText('到货确认单.pdf')).toBeNull();
  expect(within(panel).getByText('图片')).toBeInTheDocument();
});

test('需求1 · 安装弹窗同样只保留图片上传区', async () => {
  window.api.db.query.mockReset();
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('SELECT * FROM installations WHERE')) {
      return [{ id: 1, contract_id: 1, record_date: '2026-01-20', customer_confirmed: 0, remark: '' }];
    }
    if (sql.includes('FROM installation_items ii')) return [];
    if (sql.includes('attachments')) return [];
    return [];
  });

  render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
  await screen.findByTestId('installation-table');
  fireEvent.click(screen.getByText(/记录安装/));
  await screen.findByText(/安装录入/);
  expect(screen.getByTestId('installation-image-drop-zone')).toBeInTheDocument();
  expect(screen.queryByTestId('installation-file-drop-zone')).toBeNull();
});

test('需求1 · 外协弹窗同样只保留图片上传区', async () => {
  window.api.db.query.mockReset();
  window.api.db.query.mockImplementation((sql) => {
    if (sql.includes('FROM outsource_orders')) {
      return [{ id: 1, contract_id: 1, outsourcer: '华润安装', order_date: '2026-03-01', remark: '', total_amount: 8500, is_settled: 0 }];
    }
    if (sql.includes('outsource_items WHERE')) return [];
    if (sql.includes('attachments')) return [];
    return [];
  });

  render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
  await screen.findByTestId('outsource-table');
  fireEvent.click(screen.getByText(/记录外协/));
  await screen.findByText(/外协录入/);
  expect(screen.getByTestId('outsource-image-drop-zone')).toBeInTheDocument();
  expect(screen.queryByTestId('outsource-file-drop-zone')).toBeNull();
});

// ---------------------------------------------------------------------------
// 需求 2：图片缩略图网格 + 右上角叉 + 点击放大
// ---------------------------------------------------------------------------

test('需求2 · 拖入图片后以缩略图方块显示（不是文件名条），右上角小叉一点即移除且不弹确认', async () => {
  mockShipmentQueries();
  window.api.file.importFiles.mockResolvedValueOnce({
    files: [{ name: 'img1.png', filePath: 'files/aaa.png', fileType: 'image' }],
    failed: [],
  });
  const confirmSpy = jest.spyOn(window, 'confirm').mockReturnValue(true);

  render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
  await screen.findByTestId('shipment-table');
  fireEvent.click(screen.getByText(/记录发货/));
  await screen.findByText(/发货录入/);

  fireEvent.drop(screen.getByTestId('shipment-image-drop-zone'), {
    dataTransfer: { files: [{ name: 'img1.png', type: 'image/png', path: 'C:/p/img1.png' }] },
  });

  const modal = (await screen.findByText(/发货录入/)).closest('.modal-content');
  // 缩略图方块：网格容器 + <img alt="文件名">
  await waitFor(() => expect(modal.querySelector('.pending-image-grid')).toBeTruthy());
  const thumb = await within(modal).findByAltText('img1.png');
  expect(thumb.tagName).toBe('IMG');
  // 不再是「一行文件名」的条状形式
  expect(modal.querySelector('.pending-upload-list')).toBeNull();

  // 右上角小叉：一点即移除，不做二次确认
  fireEvent.click(within(modal).getByRole('button', { name: '移除图片 img1.png' }));
  await waitFor(() => expect(within(modal).queryByAltText('img1.png')).toBeNull());
  expect(confirmSpy).not.toHaveBeenCalled();
  confirmSpy.mockRestore();
});

test('需求2 · 已保存图片点右上角叉叉：一点即移除（不弹确认），物理文件与附件行仍真删', async () => {
  const imageAtt = {
    id: 50, source_type: 'shipment', source_id: 1, file_type: 'image',
    file_path: 'files/saved.jpg', original_name: '现场照片.jpg',
  };
  window.api.db.query.mockReset();
  window.api.db.query.mockImplementation((sql, params) => {
    if (sql.includes('SELECT * FROM shipments WHERE')) return mockShipments;
    if (sql.includes('FROM shipment_items si')) return mockShipmentItems[params?.[0]] || [];
    if (sql.includes('FROM attachments')) return [imageAtt];
    if (sql.includes('shipment_express')) return [];
    if (sql.includes('contact_phone')) return [{ contact_phone: '13800001234' }];
    return [];
  });
  const confirmSpy = jest.spyOn(window, 'confirm').mockReturnValue(true);

  render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
  await screen.findByTestId('shipment-table');
  fireEvent.click(within(screen.getByTestId('shipment-table')).getByText('编辑'));
  const modal = (await screen.findByText(/编辑发货/)).closest('.modal-content');
  await within(modal).findByAltText('现场照片.jpg');

  // 点右上角叉叉
  fireEvent.click(within(modal).getByRole('button', { name: '移除图片 现场照片.jpg' }));

  // ⚠️ 不弹二次确认
  expect(confirmSpy).not.toHaveBeenCalled();
  // 物理文件与附件行照旧真删
  await waitFor(() => {
    expect(window.api.file.deleteFile).toHaveBeenCalledWith('files/saved.jpg');
    expect(window.api.attachment.remove).toHaveBeenCalledWith({ id: 50 });
  });
  confirmSpy.mockRestore();
});

test('需求2 · 安装与外协的已保存图片叉叉同样不弹确认', async () => {
  const installAtt = {
    id: 60, source_type: 'installation', source_id: 1, file_type: 'image',
    file_path: 'files/inst.jpg', original_name: '安装照片.jpg',
  };
  const outsourceAtt = {
    id: 70, source_type: 'outsource', source_id: 1, file_type: 'image',
    file_path: 'files/out.jpg', original_name: '外协照片.jpg',
  };
  window.api.db.query.mockReset();
  window.api.db.query.mockImplementation((sql, params) => {
    if (sql.includes('SELECT * FROM installations WHERE')) {
      return [{ id: 1, contract_id: 1, record_date: '2026-01-20', customer_confirmed: 0, remark: '' }];
    }
    if (sql.includes('FROM installation_items ii')) {
      return [{ id: 1, installation_id: 1, item_id: 1, quantity: 2, name: '枪机', spec: 'DS-2CD', unit: '台', contract_qty: 10, cumulative: 5, cumulative_installed: 2, unit_price: 325 }];
    }
    if (sql.includes('FROM outsource_orders')) {
      return [{ id: 1, contract_id: 1, outsourcer: '华润安装', order_date: '2026-03-01', remark: '', total_amount: 8500, is_settled: 0 }];
    }
    if (sql.includes('outsource_items WHERE')) return [];
    if (sql.includes('FROM attachments')) {
      if (sql.includes("source_type = 'installation'")) return [installAtt];
      if (sql.includes("source_type = 'outsource'")) return [outsourceAtt];
      return [];
    }
    return [];
  });
  const confirmSpy = jest.spyOn(window, 'confirm').mockReturnValue(true);

  // 安装
  render(<InstallationsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
  await screen.findByTestId('installation-table');
  fireEvent.click(within(screen.getByTestId('installation-table')).getByText('编辑'));
  const instModal = (await screen.findByText(/编辑安装/)).closest('.modal-content');
  await within(instModal).findByAltText('安装照片.jpg');
  fireEvent.click(within(instModal).getByRole('button', { name: '移除图片 安装照片.jpg' }));
  await waitFor(() => expect(window.api.file.deleteFile).toHaveBeenCalledWith('files/inst.jpg'));
  expect(confirmSpy).not.toHaveBeenCalled();
  screen.getByText(/编辑安装/).closest('.modal-content').querySelector('.modal-close').click();

  // 外协
  render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
  await screen.findByTestId('outsource-table');
  fireEvent.click(within(screen.getByTestId('outsource-table')).getByText('编辑'));
  const outModal = (await screen.findByText(/编辑外协/)).closest('.modal-content');
  await within(outModal).findByAltText('外协照片.jpg');
  fireEvent.click(within(outModal).getByRole('button', { name: '移除图片 外协照片.jpg' }));
  await waitFor(() => expect(window.api.file.deleteFile).toHaveBeenCalledWith('files/out.jpg'));
  expect(confirmSpy).not.toHaveBeenCalled();

  confirmSpy.mockRestore();
});

test('需求2 · 点击缩略图本体打开大图预览', async () => {
  mockShipmentQueries();
  window.api.file.importFiles.mockResolvedValueOnce({
    files: [{ name: 'img2.png', filePath: 'files/preview.png', fileType: 'image' }],
    failed: [],
  });

  render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
  await screen.findByTestId('shipment-table');
  fireEvent.click(screen.getByText(/记录发货/));
  await screen.findByText(/发货录入/);

  fireEvent.drop(screen.getByTestId('shipment-image-drop-zone'), {
    dataTransfer: { files: [{ name: 'img2.png', type: 'image/png', path: 'C:/p/img2.png' }] },
  });

  const modal = (await screen.findByText(/发货录入/)).closest('.modal-content');
  await within(modal).findByAltText('img2.png');
  fireEvent.click(within(modal).getByRole('button', { name: '预览图片 img2.png' }));

  await waitFor(() => expect(screen.getByLabelText('图片预览')).toBeInTheDocument());
  // 大图走的是同一个 file:readFile 通道（相对路径由主进程解析）
  expect(window.api.file.readFile).toHaveBeenCalledWith('files/preview.png');
});

// ---------------------------------------------------------------------------
// 需求 3：验收模块「上传确认单文件」复选框 + 批量删除
// ---------------------------------------------------------------------------

const uploadInitial = {
  id: 9,
  upload_date: '2026-12-08',
  remark: '',
  record_ids: [5],
  attachments: [
    { id: 11, file_type: 'pdf', file_path: 'files/a.pdf', original_name: '到货确认单.pdf' },
    { id: 12, file_type: 'image', file_path: 'files/b.jpg', original_name: '扫描件.jpg' },
  ],
};

function renderAcceptanceModal() {
  return render(
    <AcceptanceUploadModal
      mode="edit"
      initial={uploadInitial}
      contractId={1}
      sourceType="shipment"
      onClose={jest.fn()}
      onSaved={jest.fn()}
    />
  );
}

test('需求3 · 「上传确认单文件」区：复选框 + 标题行批量删除按钮；未勾选置灰，勾选后可点并真删文件', async () => {
  window.api.acceptanceUpload.candidates.mockResolvedValue([]);
  window.api.attachment.remove.mockResolvedValue({ changes: 1 });

  renderAcceptanceModal();
  await screen.findByText('上传确认单文件');

  // 「已有附件」四个字下线
  expect(screen.queryByText('已有附件')).toBeNull();

  // 每个文件一行、左边一个复选框
  expect(screen.getByRole('checkbox', { name: '选择删除 到货确认单.pdf' })).toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: '选择删除 扫描件.jpg' })).toBeInTheDocument();

  // 标题行右侧的批量删除按钮：未勾选时置灰
  const deleteBtn = screen.getByRole('button', { name: '批量删除' });
  expect(deleteBtn).toBeDisabled();

  // 勾选后变可点
  fireEvent.click(screen.getByRole('checkbox', { name: '选择删除 到货确认单.pdf' }));
  await waitFor(() => expect(screen.getByRole('button', { name: '批量删除' })).not.toBeDisabled());

  // 点下去：附件行 + 物理文件都真删（不是「前端消失」）
  fireEvent.click(screen.getByRole('button', { name: '批量删除' }));
  await waitFor(() => {
    expect(window.api.attachment.remove).toHaveBeenCalledWith({ id: 11 });
    expect(window.api.file.deleteFile).toHaveBeenCalledWith('files/a.pdf');
  });
  await waitFor(() => expect(screen.queryByText('到货确认单.pdf')).toBeNull());
  // 标题行的计数同步更新（2 → 1）
  expect(screen.getByText('1 个文件')).toBeInTheDocument();
});

test('需求3 · 没勾选任何文件时点批量删除不执行任何删除', async () => {
  window.api.acceptanceUpload.candidates.mockResolvedValue([]);
  renderAcceptanceModal();
  await screen.findByText('上传确认单文件');

  const deleteBtn = screen.getByRole('button', { name: '批量删除' });
  expect(deleteBtn).toBeDisabled();
  expect(window.api.attachment.remove).not.toHaveBeenCalled();
  expect(window.api.file.deleteFile).not.toHaveBeenCalled();
});

// ---------------------------------------------------------------------------
// 需求 4：关联记录列表的列
// ---------------------------------------------------------------------------

const pickerCandidates = [
  {
    id: 5,
    record_date: '2026-12-01',
    label: '首批到货',
    remark: '首批到货',
    item_count: 2,
    items: [{ name: '枪机', quantity: 2, unit_price: 325 }],
    status_label: '待确认',
  },
];

test('需求4 · 关联记录列表：去掉明细项数，加设备明细 / 金额 / 备注，备注在状态之前', async () => {
  render(
    <RecordPickerModal
      title="选择要关联的记录"
      candidates={pickerCandidates}
      selected={[]}
      onConfirm={jest.fn()}
      onClose={jest.fn()}
    />
  );
  await screen.findByText('选择要关联的记录');

  const headers = Array.from(screen.getByRole('table').querySelectorAll('thead th'))
    .map((th) => th.textContent);
  expect(headers).not.toContain('明细项数');
  expect(headers).not.toContain('单号 / 名称');
  expect(headers).toContain('设备明细');
  expect(headers).toContain('金额');
  expect(headers).toContain('备注');

  // 列序：日期 → 设备明细 → 金额 → 备注 → 状态
  const order = headers.filter((h) => ['日期', '设备明细', '金额', '备注', '状态'].includes(h));
  expect(order).toEqual(['日期', '设备明细', '金额', '备注', '状态']);

  // 设备明细与金额按 recordAmounts.js 口径（数量 × 单价）
  expect(screen.getByText('枪机 ×2')).toBeInTheDocument();
  expect(screen.getByText('650')).toBeInTheDocument();
  // 备注列显示该条记录的备注
  expect(screen.getByText('首批到货')).toBeInTheDocument();
});

test('需求4 · 关联记录弹窗的「确定」按钮不带「（已选 X 条）」', async () => {
  render(
    <RecordPickerModal
      title="选择要关联的记录"
      candidates={pickerCandidates}
      selected={[]}
      onConfirm={jest.fn()}
      onClose={jest.fn()}
    />
  );
  await screen.findByText('选择要关联的记录');
  expect(screen.queryByText(/已选 \d+ 条/)).toBeNull();
  expect(screen.getByRole('button', { name: '确定' })).toBeInTheDocument();
});

// ---------------------------------------------------------------------------
// 需求 5 / 8 / 9：列的清理
// ---------------------------------------------------------------------------

test('需求5 · 外协记录列表没有「明细」列', async () => {
  window.api.db.query.mockReset();
  window.api.db.query.mockImplementation((sql, params) => {
    if (sql.includes('FROM outsource_orders')) {
      return [{ id: 1, contract_id: 1, outsourcer: '华润安装', order_date: '2026-03-01', remark: '', total_amount: 8500, is_settled: 0 }];
    }
    if (sql.includes('outsource_items WHERE')) {
      return [{ id: 1, order_id: 1, category: '设备安装费', name: '枪机安装调试', quantity: 10, unit_price: 500, total_price: 5000 }];
    }
    if (sql.includes('attachments')) return [];
    return [];
  });

  render(<OutsourceTab contractId={1} onDataChange={() => {}} />);
  const table = await screen.findByTestId('outsource-table');
  const headers = Array.from(table.querySelectorAll('thead th')).map((th) => th.textContent);
  expect(headers).not.toContain('明细');
  expect(headers).toContain('金额');
});

test('需求8 · 运单列只显示运单号，不再有「X 个运单 ·」前缀', async () => {
  window.api.db.query.mockReset();
  window.api.db.query.mockImplementation((sql, params) => {
    if (sql.includes('SELECT * FROM shipments WHERE')) return mockShipments;
    if (sql.includes('FROM shipment_items si')) return mockShipmentItems[params?.[0]] || [];
    if (sql.includes('FROM attachments')) return mockAttachments[params?.[0]] || [];
    if (sql.includes('shipment_express')) {
      return [{ id: 31, shipment_id: 1, express_no: 'SF1234567890', carrier: '顺丰' }];
    }
    if (sql.includes('contact_phone')) return [{ contact_phone: '13800001234' }];
    return [];
  });

  render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
  const table = await screen.findByTestId('shipment-table');
  const headers = Array.from(table.querySelectorAll('thead th')).map((th) => th.textContent);
  const cell = table.querySelectorAll('tbody tr')[0].querySelectorAll('td')[headers.indexOf('运单')];
  expect(cell.textContent).toContain('SF1234567890');
  expect(cell.textContent).not.toContain('个运单');
});

test('需求9 · 设备明细列不再有「已装 X / 已发 N」小字', async () => {
  mockShipmentQueries();
  render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
  const table = await screen.findByTestId('shipment-table');
  const headers = Array.from(table.querySelectorAll('thead th')).map((th) => th.textContent);
  const cell = table.querySelectorAll('tbody tr')[0].querySelectorAll('td')[headers.indexOf('设备明细')];
  expect(cell.textContent).toContain('枪机 ×5');
  expect(cell.textContent).not.toContain('已装');
  expect(cell.textContent).not.toContain('已发');
  expect(document.querySelector('.device-detail-opposite')).toBeNull();
});

// ---------------------------------------------------------------------------
// 需求 6 / 7：窄窗口操作列 + 合计金额对齐
// ---------------------------------------------------------------------------

test('需求6 · 操作列不裁剪、按钮允许换行（统一方案，全站一套）', async () => {
  mockShipmentQueries();
  render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
  const table = await screen.findByTestId('shipment-table');

  // 操作列单元格带统一的 col-ops 类
  const opsCell = table.querySelector('tbody tr td.col-ops');
  expect(opsCell).toBeTruthy();
  // 窄窗口下「回填快递单」「请购单」两个按钮都在
  expect(within(opsCell).getByText('回填快递单')).toBeInTheDocument();
  expect(within(opsCell).getByText('📋 请购单')).toBeInTheDocument();

  // 样式：操作列不裁剪 + 按钮换行
  expect(ruleMatching('.datatable th.col-ops').overflow).toBe('visible');
  expect(ruleMatching('.datatable td.col-ops').overflow).toBe('visible');
  const opsRule = ruleMatching('.datatable td.col-ops .row-actions');
  expect(opsRule['flex-wrap']).toBe('wrap');
});

test('需求7 · 抽屉里「合计金额」的数字与其他行对齐方式一致', async () => {
  mockShipmentQueries();
  render(<ShipmentsTab contractId={1} items={mockItems} onDataChange={() => {}} />);
  const table = await screen.findByTestId('shipment-table');
  fireEvent.click(table.querySelectorAll('tbody tr')[0]);
  const panel = (await screen.findByText(/发货详情/)).closest('.record-drawer-panel');

  const rows = Array.from(panel.querySelectorAll('tr'));
  const amountRow = rows.find((tr) => tr.querySelector('td')?.textContent === '合计金额');
  expect(amountRow).toBeTruthy();
  const valueCell = amountRow.querySelectorAll('td')[1];
  // 与「备注」等其它行一样：不带右对齐 / 数字类的特殊类
  expect(valueCell.className).toBe('');
  expect(valueCell.textContent).toBe('1,625');

  const remarkRow = rows.find((tr) => tr.querySelector('td')?.textContent === '备注');
  expect(remarkRow.querySelectorAll('td')[1].className).toBe(valueCell.className);
});
