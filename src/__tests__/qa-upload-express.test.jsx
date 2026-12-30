/**
 * @jest-environment jsdom
 *
 * QA · 上传 / 快递单回写 / 验收记录上传 · 渲染层专项测试
 *
 * 覆盖：
 *   D. 图片拖拽上传（正常 / 非图片 / 多文件 / 部分失败 / 拖到非上传区 / 取消）
 *   E. 图片点击上传（正常 / 取消选择 / 重复上传 / 删除后重传）
 *   F. 快递单回写（空单号 / 未勾选货物 / 数量超发货量 / 正常回写 / 合并提示）
 *   G. 验收记录上传（不支持格式 / 无关联记录 / 无文件 / 保存失败提示 / 正常保存）
 */

import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import ShipmentsTab from '../../renderer/components/ShipmentsTab';
import ShipmentFormPage from '../../renderer/pages/forms/ShipmentFormPage';
import AcceptanceUploadFormPage from '../../renderer/pages/forms/AcceptanceUploadFormPage';
import ShipmentExpressModal from '../../renderer/components/ShipmentExpressModal';

const contractItems = [{ id: 1, name: '塔式起重机', spec: 'QTZ80', quantity: 10, unit: '台', is_supplement: 0 }];

function setupShipments(shipmentRows = [{ id: 1, record_date: '2026-12-08', remark: 'SH-001', customer_confirmed: 0 }]) {
  jest.clearAllMocks();
  window.api.db.query.mockImplementation(async (sql) => {
    if (sql.startsWith('SELECT * FROM shipments')) return shipmentRows;
    // 整页表单编辑回填（明细 + 排除自身的已发量子查询）
    if (sql.includes('SELECT si.*, ci.name')) {
      return [{ id: 1, item_id: 1, quantity: 2, name: '塔式起重机', spec: 'QTZ80', unit: '台', contract_qty: 10, unit_price: 100, is_supplement: 0, shipped: 5 }];
    }
    if (sql.includes('FROM contract_items WHERE id')) {
      return [{ id: 1, name: '塔式起重机', spec: 'QTZ80', unit: '台', quantity: 10, unit_price: 100, total_price: 1000 }];
    }
    if (sql.includes('FROM shipment_express')) return [];
    if (sql.includes('SUM(si.quantity) FROM shipment_items')) return [{ item_id: 1, total: 5 }];
    if (sql.includes('SUM(si2.quantity) FROM shipment_items si2')) {
      return [{ id: 1, item_id: 1, name: '塔式起重机', spec: 'QTZ80', unit: '台', contract_qty: 10, quantity: 2, cumulative: 2 }];
    }
    if (sql.includes('SELECT * FROM attachments')) return [];
    if (sql.includes('SELECT contact_phone')) return [{ contact_phone: '13812345678' }];
    return [];
  });
  window.api.db.run.mockResolvedValue({ lastInsertRowid: 1, changes: 1 });
  window.api.file.selectFiles.mockResolvedValue([]);
  window.api.file.saveFile.mockResolvedValue('C:/data/files/uuid.png');
  // 拖拽 / 点击上传都走「主进程一次异步导入」（授权 + 复制进 data/files）
  window.api.file.importFiles.mockImplementation(async (entries) => {
    const list = Array.isArray(entries) ? entries : [];
    return {
      files: list.map((entry) => {
        const rawName = (entry && entry.name)
          || (typeof entry === 'string' ? entry.split(/[\\/]/).pop() : 'file.png');
        const dot = rawName.lastIndexOf('.');
        const ext = dot < 0 ? '.png' : rawName.slice(dot).toLowerCase();
        global.__qaImportSeq = (global.__qaImportSeq || 0) + 1;
        return {
          name: rawName,
          filePath: `files/qa-${global.__qaImportSeq}${ext}`,
          fileType: ext === '.pdf' ? 'pdf' : 'image',
          ext,
        };
      }),
      failed: [],
    };
  });
  window.api.file.deleteFile.mockResolvedValue(true);
  window.api.shell.openPath.mockResolvedValue('');
  window.api.webUtils.getPathForFile.mockImplementation(f => f?.path || '');
  window.api.attachment.create.mockResolvedValue({ id: 77 });
  window.api.express.create.mockResolvedValue({ id: 11, merged: false });
  window.alert = jest.fn();
}

/**
 * 打开「编辑发货」整页表单（需求③：编辑不再走弹窗）。
 * 图片上传入口在整页表单的图片区（详情抽屉只读），
 * 文件先进入待上传队列，保存记录时再统一建附件记录。
 */
async function openEditModal() {
  render(<ShipmentFormPage contractId={1} recordId={1} items={contractItems} onExit={jest.fn()} />);
  await waitFor(() => expect(screen.getByTestId('shipment-image-drop-zone')).toBeInTheDocument());
}

/** 保存记录（编辑态按钮文案是「更新」；待上传队列随之落库） */
async function saveRecord() {
  fireEvent.click(screen.getByRole('button', { name: /^(保存|更新)$/ }));
}

describe('D · 图片拖拽上传', () => {
  beforeEach(() => setupShipments());

  test('D01 拖入正常图片 → 进入待上传队列，保存后生成附件记录', async () => {
    await openEditModal();
    fireEvent.drop(screen.getByTestId('shipment-image-drop-zone'), {
      dataTransfer: { files: [{ name: 'a.png', type: 'image/png', path: 'C:/p/a.png' }] },
    });
    await waitFor(() => expect(screen.getByAltText('a.png')).toBeInTheDocument());
    await saveRecord();
    await waitFor(() => {
      expect(window.api.attachment.create).toHaveBeenCalledWith(
        expect.objectContaining({ sourceType: 'shipment', fileType: 'image' })
      );
    });
  });

  test('D02 拖入非图片文件 → 拒绝并弹出可定位警告，不写库', async () => {
    await openEditModal();
    fireEvent.drop(screen.getByTestId('shipment-image-drop-zone'), {
      dataTransfer: { files: [{ name: 'a.txt', type: 'text/plain', path: 'C:/p/a.txt' }] },
    });
    const err = await screen.findByRole('alert');
    expect(err).toHaveClass('toast', 'toast-danger');
    expect(err.textContent).toMatch(/请拖入有效的图片文件/);
    expect(window.alert).not.toHaveBeenCalled();
    expect(window.api.attachment.create).not.toHaveBeenCalled();
  });

  test('D03 拖入多个文件 → 逐个上传，任一失败不影响其它', async () => {
    await openEditModal();
    // 导入层逐个回报成败：2 号文件失败，其余成功
    window.api.file.importFiles.mockResolvedValueOnce({
      files: [
        { name: '1.png', filePath: 'files/1.png', fileType: 'image' },
        { name: '3.png', filePath: 'files/3.png', fileType: 'image' },
      ],
      failed: [{ name: '2.png', reason: '磁盘空间不足' }],
    });
    fireEvent.drop(screen.getByTestId('shipment-image-drop-zone'), {
      dataTransfer: {
        files: [
          { name: '1.png', type: 'image/png', path: 'C:/p/1.png' },
          { name: '2.png', type: 'image/png', path: 'C:/p/2.png' },
          { name: '3.png', type: 'image/png', path: 'C:/p/3.png' },
        ],
      },
    });
    await waitFor(() => {
      const err = screen.getByRole('alert');
      expect(err).toHaveClass('toast', 'toast-danger');
      expect(err.textContent).toMatch(/上传 2\.png 失败/);
      expect(err.textContent).toMatch(/磁盘空间不足/);
    });
    expect(window.alert).not.toHaveBeenCalled();
    // 成功导入的 2 个文件进待上传队列，保存后各建一条附件记录
    await waitFor(() => expect(screen.getByAltText('1.png')).toBeInTheDocument());
    await saveRecord();
    await waitFor(() => expect(window.api.attachment.create).toHaveBeenCalledTimes(2));
  });

  test('D04 拖到非上传区域（弹窗其它位置）→ 不触发上传', async () => {
    await openEditModal();
    fireEvent.drop(screen.getByText('编辑发货'), {
      dataTransfer: { files: [{ name: 'a.png', type: 'image/png', path: 'C:/p/a.png' }] },
    });
    expect(window.api.attachment.create).not.toHaveBeenCalled();
  });

  test('D05 拖拽中途离开（dragLeave）→ 取消高亮，不上传', async () => {
    await openEditModal();
    const zone = screen.getByTestId('shipment-image-drop-zone');
    fireEvent.dragOver(zone, { dataTransfer: { files: [] } });
    fireEvent.dragLeave(zone, { dataTransfer: { files: [] } });
    fireEvent.drop(zone, { dataTransfer: { files: [] } });
    expect(window.api.attachment.create).not.toHaveBeenCalled();
  });
});

describe('E · 图片点击上传', () => {
  beforeEach(() => setupShipments());

  test('E01 点击拖拽区 → 弹出选择 → 选中图片 → 保存后生成附件', async () => {
    await openEditModal();
    window.api.file.selectFiles.mockResolvedValue(['C:/p/a.png']);
    fireEvent.click(screen.getByTestId('shipment-image-drop-zone'));
    await waitFor(() => expect(screen.getByAltText('a.png')).toBeInTheDocument());
    await saveRecord();
    await waitFor(() => expect(window.api.attachment.create).toHaveBeenCalled());
  });

  test('E02 取消选择 → 不上传、不报错', async () => {
    await openEditModal();
    window.api.file.selectFiles.mockResolvedValue([]);
    fireEvent.click(screen.getByTestId('shipment-image-drop-zone'));
    await waitFor(() => expect(window.api.file.selectFiles).toHaveBeenCalled());
    expect(window.api.attachment.create).not.toHaveBeenCalled();
    expect(window.alert).not.toHaveBeenCalled();
  });

  test('E03 重复上传同一张图 → 产生两条独立附件（当前语义）', async () => {
    await openEditModal();
    window.api.file.selectFiles.mockResolvedValue(['C:/p/a.png']);
    fireEvent.click(screen.getByTestId('shipment-image-drop-zone'));
    await waitFor(() => expect(screen.getAllByAltText('a.png').length).toBe(1));
    fireEvent.click(screen.getByTestId('shipment-image-drop-zone'));
    await waitFor(() => expect(screen.getAllByAltText('a.png').length).toBe(2));
    await saveRecord();
    await waitFor(() => expect(window.api.attachment.create).toHaveBeenCalledTimes(2));
  });

  test('E04 删除已上传附件 → 物理文件与记录都被清理', async () => {
    const att = { id: 50, file_type: 'image', file_path: 'files/img.png', original_name: 'img.png', source_id: 1 };
    setupShipments();
    window.api.db.query.mockImplementation(async (sql) => {
      if (sql.startsWith('SELECT * FROM shipments')) {
        return [{ id: 1, record_date: '2026-12-08', remark: 'SH-001', customer_confirmed: 0 }];
      }
      // 整页表单编辑回填
      if (sql.includes('SELECT si.*, ci.name')) {
        return [{ id: 1, item_id: 1, quantity: 2, name: '塔式起重机', spec: 'QTZ80', unit: '台', contract_qty: 10, unit_price: 100, is_supplement: 0, shipped: 5 }];
      }
    if (sql.includes('FROM contract_items WHERE id')) {
      return [{ id: 1, name: '塔式起重机', spec: 'QTZ80', unit: '台', quantity: 10, unit_price: 100, total_price: 1000 }];
    }
      if (sql.includes('FROM shipment_express')) return [];
      if (sql.includes('SUM(si.quantity) FROM shipment_items')) return [{ item_id: 1, total: 5 }];
      if (sql.includes('SUM(si2.quantity) FROM shipment_items si2')) {
        return [{ id: 1, item_id: 1, name: '塔式起重机', spec: 'QTZ80', unit: '台', contract_qty: 10, quantity: 2, cumulative: 2 }];
      }
      if (sql.includes('SELECT * FROM attachments')) return [att];
      if (sql.includes('SELECT contact_phone')) return [{ contact_phone: '13812345678' }];
      return [];
    });
    await openEditModal();
    // 已有图片在整页表单图片区以缩略图方块显示，可以移除
    const modal = screen.getByText(/编辑发货/).closest('.pageform');
    await waitFor(() => expect(within(modal).getByAltText('img.png')).toBeInTheDocument());
    fireEvent.click(within(modal).getByRole('button', { name: '移除图片 img.png' }));
    await waitFor(() => {
      expect(window.api.file.deleteFile).toHaveBeenCalledWith('files/img.png');
      expect(window.api.attachment.remove).toHaveBeenCalledWith({ id: 50 });
    });
    // ⚠️ 图片右上角叉叉：一点即移除，**不弹二次确认**（物理文件与附件行仍真删）
    expect(global.confirmDialogVisible()).toBe(false);
  });
});

describe('F · 快递单回写', () => {
  beforeEach(() => setupShipments());

  const openExpressModal = async () => {
    render(<ShipmentsTab contractId={1} items={contractItems} onDataChange={jest.fn()} />);
    await waitFor(() => screen.getByText(/塔式起重机 ×2/));
    // 回填入口在列表操作列
    fireEvent.click(screen.getByRole('button', { name: '回填快递单' }));
    await waitFor(() => screen.getByText('关联货物（可多选）'));
  };

  test('F01 单号为空 → 阻止提交并弹顶部悬浮 Toast（不调 window.alert）', async () => {
    await openExpressModal();
    fireEvent.click(screen.getByRole('checkbox', { name: '选择该行' }));
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    const err = screen.getByRole('alert');
    expect(err).toHaveClass('toast', 'toast-danger');
    expect(err).toHaveTextContent('请输入快递单号');
    expect(window.alert).not.toHaveBeenCalled();
    expect(window.api.express.create).not.toHaveBeenCalled();
  });

  test('F02 未勾选任何关联货物 → 阻止提交并弹顶部悬浮 Toast（不调 window.alert）', async () => {
    await openExpressModal();
    fireEvent.change(screen.getByPlaceholderText('快递单号'), { target: { value: 'SF123' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    const err = screen.getByRole('alert');
    expect(err).toHaveClass('toast', 'toast-danger');
    expect(err).toHaveTextContent('请至少勾选一项关联货物');
    expect(window.alert).not.toHaveBeenCalled();
    expect(window.api.express.create).not.toHaveBeenCalled();
  });

  test('F03 正常回写 → 调用 express.create，载荷含单号/公司/关联货物', async () => {
    await openExpressModal();
    fireEvent.change(screen.getByPlaceholderText('快递单号'), { target: { value: 'SF1234567890' } });
    fireEvent.change(screen.getByPlaceholderText(/快递公司/), { target: { value: '顺丰' } });
    fireEvent.click(screen.getByRole('checkbox', { name: '选择该行' }));
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(window.api.express.create).toHaveBeenCalled());
    const call = window.api.express.create.mock.calls[0][0];
    expect(call.expressNo).toBe('SF1234567890');
    expect(call.carrier).toBe('顺丰');
    expect(call.shipmentId).toBe(1);
    expect(call.items).toEqual([{ item_id: 1, quantity: 2 }]);
  });

  test('F04 重复回写同一单号（后端返回 merged）→ 显示非阻塞合并提示（不调 window.alert）', async () => {
    setupShipments();
    window.api.express.create.mockResolvedValue({ id: 11, merged: true });
    render(<ShipmentsTab contractId={1} items={contractItems} onDataChange={jest.fn()} />);
    await waitFor(() => screen.getByText(/塔式起重机 ×2/));
    fireEvent.click(screen.getByRole('button', { name: '回填快递单' }));
    await waitFor(() => screen.getByText('关联货物（可多选）'));
    fireEvent.change(screen.getByPlaceholderText('快递单号'), { target: { value: 'SF123' } });
    fireEvent.click(screen.getByRole('checkbox', { name: '选择该行' }));
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => {
      const notice = screen.getByText(/已合并到原运单/).closest('[role="status"]');
      expect(notice).toBeTruthy();
      expect(notice).toHaveClass('toast', 'toast-info');
    });
    expect(window.alert).not.toHaveBeenCalled();
  });

  test('F05 回写失败（后端抛错）→ 悬浮 Toast 显示错误，弹窗不关闭（不调 window.alert）', async () => {
    setupShipments();
    window.api.express.create.mockRejectedValue(new Error('运单数量校验未通过：塔式起重机：本单号数量 99 超过本次发货量 2'));
    render(<ShipmentsTab contractId={1} items={contractItems} onDataChange={jest.fn()} />);
    await waitFor(() => screen.getByText(/塔式起重机 ×2/));
    fireEvent.click(screen.getByRole('button', { name: '回填快递单' }));
    await waitFor(() => screen.getByText('关联货物（可多选）'));
    fireEvent.change(screen.getByPlaceholderText('快递单号'), { target: { value: 'SF123' } });
    fireEvent.click(screen.getByRole('checkbox', { name: '选择该行' }));
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => {
      const err = screen.getByRole('alert');
      expect(err).toHaveClass('toast', 'toast-danger');
      expect(err).toHaveTextContent(/保存失败.*超过本次发货量/);
    });
    expect(window.alert).not.toHaveBeenCalled();
    expect(screen.getByText('关联货物（可多选）')).toBeInTheDocument();
  });

  test('F06 运单弹窗单独渲染：空单号/未勾选 → 悬浮 Toast 提示且不调用 onSave', () => {
    const onSave = jest.fn();
    render(
      <ShipmentExpressModal
        express={null}
        items={[{ item_id: 1, name: '塔式起重机', spec: 'QTZ80', quantity: 2 }]}
        usedQty={{}}
        onClose={jest.fn()}
        onSave={onSave}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    const err = screen.getByRole('alert');
    expect(err).toHaveClass('toast', 'toast-danger');
    expect(err).toHaveTextContent('请输入快递单号');
    expect(window.alert).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe('G · 验收记录上传', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.api.acceptanceUpload.candidates.mockResolvedValue([
      { id: 5, record_date: '2026-12-01', label: 'SH-001', item_count: 2, status_label: '待确认' },
    ]);
    window.api.acceptanceUpload.create.mockResolvedValue({ id: 9 });
    window.api.file.selectFiles.mockResolvedValue([]);
    window.api.webUtils.getPathForFile.mockImplementation(f => f?.path || '');
    window.alert = jest.fn();
  });

  const openModal = () => {
    // 需求③：验收上传单新增改整页表单
    render(
      <AcceptanceUploadFormPage
        contractId={1}
        sourceType="shipment"
        onExit={jest.fn()}
      />
    );
    return screen.getByTestId('acc-drop-zone');
  };

  test('G01 未选关联记录 → 确定按钮禁用（阻止提交）', async () => {
    openModal();
    await waitFor(() => expect(screen.getByRole('button', { name: '保存' })).toBeDisabled());
  });

  test('G02 未选文件 → 确定按钮禁用（阻止提交）', async () => {
    openModal();
    await waitFor(() => expect(screen.getByRole('button', { name: /选择记录/ })).toBeInTheDocument());
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
  });

  test('G03 拖入不支持的文件类型 → 给出明确警告，不加入待上传列表', async () => {
    const zone = openModal();
    await waitFor(() => expect(zone).toBeInTheDocument());
    fireEvent.drop(screen.getByTestId('acc-drop-zone'), {
      dataTransfer: { files: [{ name: 'a.exe', type: 'application/octet-stream', path: 'C:/p/a.exe' }] },
    });
    await waitFor(() => {
      expect(screen.getByText(/不支持的文件类型/)).toBeInTheDocument();
    });
    expect(screen.getByText(/只支持 PDF \/ Word \/ Excel \/ 图片/)).toBeInTheDocument();
  });

  test('G04 拖入空（无有效路径）→ 提示请拖入有效的文件', async () => {
    const zone = openModal();
    await waitFor(() => expect(zone).toBeInTheDocument());
    window.api.webUtils.getPathForFile.mockImplementationOnce(() => '');
    fireEvent.drop(screen.getByTestId('acc-drop-zone'), { dataTransfer: { files: [{ name: 'a.pdf', type: 'application/pdf', path: '' }] } });
    await waitFor(() => {
      expect(screen.getByText('请拖入有效的文件')).toBeInTheDocument();
    });
  });

  test('G05 选好记录 + 文件 → 保存成功 → 载荷完整', async () => {
    const zone = openModal();
    await waitFor(() => expect(zone).toBeInTheDocument());
    // 选关联记录
    fireEvent.click(screen.getByRole('button', { name: /选择记录/ }));
    await waitFor(() => expect(screen.getByText('选择要关联的记录')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('checkbox', { name: /SH-001/ }));
    // 关联记录弹窗的「确定」按钮不再带「（已选 N 条）」后缀
    const picker = screen.getByText('选择要关联的记录').closest('.modal-content');
    fireEvent.click(within(picker).getByRole('button', { name: '确认' }));
    // 加文件
    fireEvent.drop(screen.getByTestId('acc-drop-zone'), {
      dataTransfer: { files: [{ name: 'a.pdf', type: 'application/pdf', path: 'C:/p/a.pdf' }] },
    });
    await waitFor(() => expect(screen.getByText('a.pdf')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => expect(window.api.acceptanceUpload.create).toHaveBeenCalled());
    const call = window.api.acceptanceUpload.create.mock.calls[0][0];
    expect(call.recordIds).toEqual([5]);
    // 文件已在主进程导入 data/files，弹窗提交的是 data/files 下的相对路径
    expect(call.files).toEqual([{ filePath: expect.stringMatching(/^files\//) }]);
    expect(call.sourceType).toBe('shipment');
  });

  test('G06 保存失败（后端抛错）→ 弹窗内显示可定位错误，不静默', async () => {
    window.api.acceptanceUpload.create.mockRejectedValue(new Error('记录 5 已被其它上传单关联'));
    const zone = openModal();
    await waitFor(() => expect(zone).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /选择记录/ }));
    await waitFor(() => expect(screen.getByText('选择要关联的记录')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('checkbox', { name: /SH-001/ }));
    // 关联记录弹窗的「确定」按钮不再带「（已选 N 条）」后缀
    const picker = screen.getByText('选择要关联的记录').closest('.modal-content');
    fireEvent.click(within(picker).getByRole('button', { name: '确认' }));
    fireEvent.drop(screen.getByTestId('acc-drop-zone'), {
      dataTransfer: { files: [{ name: 'a.pdf', type: 'application/pdf', path: 'C:/p/a.pdf' }] },
    });
    await waitFor(() => expect(screen.getByText('a.pdf')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await waitFor(() => {
      expect(screen.getByText(/已被其它上传单关联/)).toBeInTheDocument();
    });
  });

  test('G07 已添加的文件可移除 → 行末 × 已下线，走「勾选 + 批量删除」移除后确定按钮回到禁用', async () => {
    const zone = openModal();
    await waitFor(() => expect(zone).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /选择记录/ }));
    await waitFor(() => expect(screen.getByText('选择要关联的记录')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('checkbox', { name: /SH-001/ }));
    // 关联记录弹窗的「确定」按钮不再带「（已选 N 条）」后缀
    const picker = screen.getByText('选择要关联的记录').closest('.modal-content');
    fireEvent.click(within(picker).getByRole('button', { name: '确认' }));
    fireEvent.drop(screen.getByTestId('acc-drop-zone'), {
      dataTransfer: { files: [{ name: 'a.pdf', type: 'application/pdf', path: 'C:/p/a.pdf' }] },
    });
    await waitFor(() => expect(screen.getByText('a.pdf')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: '保存' })).not.toBeDisabled();

    // ⚠️ 行末的「×」移除按钮已下线，标题行的文件计数也下线了
    expect(screen.queryByRole('button', { name: /移除文件 a\.pdf/ })).toBeNull();
    expect(screen.queryByText(/个文件/)).toBeNull();

    // 删「刚拖进来还没保存」的文件统一走「勾选 + 批量删除」（口径⑨：先过应用内确认）：
    // 物理文件一起删（file:deleteFile），文件行消失
    fireEvent.click(screen.getByRole('checkbox', { name: '选择删除 a.pdf' }));
    fireEvent.click(screen.getByRole('button', { name: '批量删除' }));
    const dlg = screen.getByText('删除文件');
    fireEvent.click(within(dlg.closest('.modal-content')).getByRole('button', { name: '删除' }));
    await waitFor(() => expect(screen.queryByText('a.pdf')).not.toBeInTheDocument());
    expect(window.api.file.deleteFile).toHaveBeenCalledWith(
      expect.stringMatching(/^files\/qa-\d+\.pdf$/)
    );
    expect(screen.getByRole('button', { name: '保存' })).toBeDisabled();
  });
});
