/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import OutsourceTab from '../../renderer/components/OutsourceTab';

describe('Scenario: 外协记录tab页', () => {
  const contractId = 1;

  const buildMockItems = (count) => {
    const items = [];
    for (let i = 0; i < count; i++) {
      items.push({
        id: i + 1,
        order_id: 1,
        category: '设备安装费',
        name: `设备${i + 1}`,
        spec: 'X-100',
        unit: '台',
        quantity: 5,
        unit_price: 100,
        total_price: 500,
        remark: `备注${i + 1}`,
      });
    }
    return items;
  };

  beforeEach(() => {
    jest.clearAllMocks();

    window.api.db.query.mockImplementation(async (sql) => {
      if (sql.includes('FROM outsource_orders')) {
        return [
          { id: 1, contract_id: contractId, outsourcer: '施工单位A', order_date: '2026-06-20', remark: '测试备注', total_amount: 500, is_settled: 0, installation_id: null, installation_date: null },
        ];
      }
      if (sql.startsWith('SELECT * FROM outsource_items')) {
        return buildMockItems(1);
      }
      if (sql.includes('SELECT * FROM attachments')) return [];
      return [];
    });
    window.api.db.run.mockResolvedValue({ lastInsertRowid: 1, changes: 1 });
    window.api.file.deleteFile.mockResolvedValue(true);
    window.api.file.saveFile.mockResolvedValue('C:\\test\\file.jpg');
    window.api.shell.openPath.mockResolvedValue('');
    window.api.webUtils.getPathForFile.mockImplementation(f => f?.path || '');
    window.api.dialog.selectExcel.mockResolvedValue(null);
    window.api.excel.parseWorkbook.mockResolvedValue([]);
  });

  // === Entry Modal Tests ===

  it('点击记录外协打开录入弹窗', async () => {
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('记录外协'));
    fireEvent.click(screen.getByText('记录外协'));
    await waitFor(() => {
      expect(screen.getByText('外协录入')).toBeInTheDocument();
    });
  });

  it('录入弹窗包含 reordered 列（8列 + 删除）和备注字段', async () => {
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('记录外协'));
    fireEvent.click(screen.getByText('记录外协'));
    await waitFor(() => screen.getByText('外协录入'));

    // Column headers in the new order
    expect(screen.getByText('类别')).toBeInTheDocument();
    expect(screen.getByText('项目名称')).toBeInTheDocument();
    expect(screen.getByText('规格型号')).toBeInTheDocument();
    expect(screen.getByText('单位')).toBeInTheDocument();
    expect(screen.getAllByText('数量')[0]).toBeInTheDocument();
    expect(screen.getAllByText('单价')[0]).toBeInTheDocument();
    expect(screen.getAllByText('金额')[0]).toBeInTheDocument();
    expect(screen.getAllByText('备注')[0]).toBeInTheDocument();
  });

  it('录入弹窗包含下载模板和从Excel导入按钮', async () => {
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('记录外协'));
    fireEvent.click(screen.getByText('记录外协'));
    await waitFor(() => screen.getByText('外协录入'));
    expect(screen.getByText('下载模板')).toBeInTheDocument();
    expect(screen.getByText('从Excel导入')).toBeInTheDocument();
  });

  it('点击下载模板调用generateWorkbook', async () => {
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('记录外协'));
    fireEvent.click(screen.getByText('记录外协'));
    await waitFor(() => screen.getByText('外协录入'));

    fireEvent.click(screen.getByText('下载模板'));
    await waitFor(() => {
      expect(window.api.excel.generateWorkbook).toHaveBeenCalled();
      const callArg = window.api.excel.generateWorkbook.mock.calls[0][0];
      expect(callArg.sheets[0].rows[0]).toEqual(['类别', '项目名称', '数量', '单价', '金额', '规格型号', '单位', '备注']);
      expect(callArg.defaultName).toContain('模板');
      // Verify data validation (dropdown) is passed for the 类别 column
      expect(callArg.validations).toBeDefined();
      expect(callArg.validations).toHaveLength(1);
      expect(callArg.validations[0]).toMatchObject({
        sheet: '外协明细',
        range: 'A2:A100',
        allowBlank: true,
        formulae: expect.stringContaining('安装辅材费'),
      });
      expect(callArg.validations[0].formulae).toContain('设备安装费');
      expect(callArg.validations[0].formulae).toContain('其他费用');
    });
  });

  it('点击添加一行增加空行', async () => {
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('记录外协'));
    fireEvent.click(screen.getByText('记录外协'));
    await waitFor(() => screen.getByText('外协录入'));
    fireEvent.click(screen.getByText('+ 添加一行'));
    // Should now have 2 rows with name inputs
    const nameInputs = screen.getAllByPlaceholderText('项目名称');
    expect(nameInputs.length).toBe(2);
  });

  it('取消按钮关闭弹窗', async () => {
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('记录外协'));
    fireEvent.click(screen.getByText('记录外协'));
    await waitFor(() => screen.getByText('外协录入'));
    fireEvent.click(screen.getByText('取消'));
    await waitFor(() => {
      expect(screen.queryByText('外协录入')).not.toBeInTheDocument();
    });
  });

  // === OutsourceCard Tests ===

  it('卡片显示外协单位和日期', async () => {
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => {
      expect(screen.getByText('施工单位A')).toBeInTheDocument();
      expect(screen.getByText('2026-06-20')).toBeInTheDocument();
    });
  });

  it('未结算时卡片显示未结算标签', async () => {
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => {
      expect(screen.getByText('未结算')).toBeInTheDocument();
    });
  });

  it('已结算时卡片显示已结算标签', async () => {
    window.api.db.query.mockImplementation(async (sql) => {
      if (sql.includes('FROM outsource_orders')) {
        return [
          { id: 1, contract_id: contractId, outsourcer: '施工单位A', order_date: '2026-06-20', remark: '', total_amount: 500, is_settled: 1 },
        ];
      }
      if (sql.startsWith('SELECT * FROM outsource_items')) return buildMockItems(1);
      if (sql.includes('SELECT * FROM attachments')) return [];
      return [];
    });

    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => {
      expect(screen.getByText('已结算')).toBeInTheDocument();
    });
  });

  it('列表显示金额（「明细」列已下线，不再显示项数）', async () => {
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => {
      expect(screen.getByText(/¥500/)).toBeInTheDocument();
    });
    // 第 5 轮：外协记录列表去掉「明细」列
    expect(screen.queryByText(/1 项/)).not.toBeInTheDocument();
  });

  // === Detail Modal Tests ===

  it('点击卡片打开详情模态框', async () => {
    window.api.db.query.mockImplementation(async (sql) => {
      if (sql.includes('FROM outsource_orders')) {
        return [
          { id: 1, contract_id: contractId, outsourcer: '施工单位A', order_date: '2026-06-20', remark: '测试备注', total_amount: 500, is_settled: 0 },
        ];
      }
      if (sql.startsWith('SELECT * FROM outsource_items')) return buildMockItems(1);
      if (sql.includes('SELECT * FROM attachments')) return [];
      return [];
    });

    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('施工单位A'));
    fireEvent.click(screen.getByText('施工单位A'));
    await waitFor(() => {
      expect(screen.getByText(/外协详情/)).toBeInTheDocument();
    });
  });

  it('详情抽屉渲染基本信息 / 设备明细 / 图片分区（附件区已下线），结算按钮与确认单入口已移除', async () => {
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('施工单位A'));
    fireEvent.click(screen.getByText('施工单位A'));
    await waitFor(() => screen.getByText(/外协详情/));
    const drawer = screen.getByText(/外协详情/).closest('.record-drawer-panel');
    expect(within(drawer).getByText(/设备明细/)).toBeInTheDocument();
    expect(within(drawer).getByText(/图片/)).toBeInTheDocument();
    // 第 5 轮：外协模块的附件区整体下线（库里历史附件数据仍保留）
    expect(within(drawer).queryByText(/附件/)).not.toBeInTheDocument();
    expect(within(drawer).queryByText(/上传确认附件/)).not.toBeInTheDocument();
    expect(within(drawer).queryByText('💰 确认结算')).not.toBeInTheDocument();
    expect(within(drawer).queryByText('取消结算')).not.toBeInTheDocument();
  });

  it('详情模态框显示订单级备注', async () => {
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('施工单位A'));
    fireEvent.click(screen.getByText('施工单位A'));
    await waitFor(() => screen.getByText(/外协详情/));
    expect(screen.getAllByText(/测试备注/).length).toBeGreaterThanOrEqual(1);
  });

  it('详情模态框显示费用明细表格（含备注列）', async () => {
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('施工单位A'));
    fireEvent.click(screen.getByText('施工单位A'));
    await waitFor(() => screen.getByText(/外协详情/));
    const drawer = screen.getByText(/外协详情/).closest('.record-drawer-panel');
    expect(within(drawer).getByText('设备1')).toBeInTheDocument();
    expect(within(drawer).getByText('备注1')).toBeInTheDocument();
  });

  it('详情抽屉里没有导出Excel按钮（导出只在列表里勾选后进行）', async () => {
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('施工单位A'));
    fireEvent.click(screen.getByText('施工单位A'));
    await waitFor(() => screen.getByText(/外协详情/));
    const drawer = screen.getByText(/外协详情/).closest('.record-drawer-panel');
    expect(within(drawer).queryByText('导出Excel')).toBeNull();
    // 列表工具栏的「导出外协明细表」仍在
    expect(screen.getByText('导出外协明细表')).toBeInTheDocument();
  });

  it('详情抽屉底部「关闭」按钮关闭抽屉', async () => {
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('施工单位A'));
    fireEvent.click(screen.getByText('施工单位A'));
    await waitFor(() => screen.getByText(/外协详情/));
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    await waitFor(() => {
      expect(screen.queryByText(/外协详情/)).not.toBeInTheDocument();
    });
  });

  // === 结算与确认单入口已收敛到「外协结算上传」工作台 ===

  it('详情模态框里不再有确认结算 / 取消结算按钮', async () => {
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('施工单位A'));
    fireEvent.click(screen.getByText('施工单位A'));
    await waitFor(() => screen.getByText(/外协详情/));
    expect(screen.queryByText('💰 确认结算')).not.toBeInTheDocument();
    expect(screen.queryByText('取消结算')).not.toBeInTheDocument();
  });

  it('已结算的外协单在详情模态框里也不再有取消结算按钮', async () => {
    window.api.db.query.mockImplementation(async (sql) => {
      if (sql.includes('FROM outsource_orders')) {
        return [
          { id: 1, contract_id: contractId, outsourcer: '施工单位A', order_date: '2026-06-20', remark: '', total_amount: 500, is_settled: 1 },
        ];
      }
      if (sql.startsWith('SELECT * FROM outsource_items')) return buildMockItems(1);
      if (sql.includes('SELECT * FROM attachments')) return [];
      return [];
    });

    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('施工单位A'));
    fireEvent.click(screen.getByText('施工单位A'));
    await waitFor(() => screen.getByText(/外协详情/));
    expect(screen.queryByText('取消结算')).not.toBeInTheDocument();
  });

  // === 确认单附件：入口已移到工作台，弹窗里只剩图片库 ===

  it('无确认附件时不再显示上传确认附件按钮', async () => {
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('施工单位A'));
    fireEvent.click(screen.getByText('施工单位A'));
    await waitFor(() => screen.getByText(/外协详情/));
    expect(screen.queryByText(/上传确认附件/)).not.toBeInTheDocument();
  });

  it('PDF / Word 附件不再出现在详情模态框里（已属验收上传单）', async () => {
    window.api.db.query.mockImplementation(async (sql) => {
      if (sql.includes('FROM outsource_orders')) {
        return [
          { id: 1, contract_id: contractId, outsourcer: '施工单位A', order_date: '2026-06-20', remark: '', total_amount: 500, is_settled: 0 },
        ];
      }
      if (sql.startsWith('SELECT * FROM outsource_items')) return buildMockItems(1);
      if (sql.includes('SELECT * FROM attachments')) {
        return [
          { id: 1, source_type: 'outsource', source_id: 1, file_type: 'pdf', file_path: 'C:\\test\\confirm.pdf', original_name: '确认单.pdf' },
          { id: 2, source_type: 'outsource', source_id: 1, file_type: 'word', file_path: 'C:\\test\\confirm.docx', original_name: '确认单.docx' },
        ];
      }
      return [];
    });

    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('施工单位A'));
    fireEvent.click(screen.getByText('施工单位A'));
    await waitFor(() => screen.getByText(/外协详情/));
    // 第 5 轮：外协模块的附件区整体下线 —— PDF / Word 既不在附件区，也不在图片区
    const drawer = screen.getByText(/外协详情/).closest('.record-drawer-panel');
    expect(within(drawer).queryByLabelText(/查看 确认单\.pdf/)).not.toBeInTheDocument();
    expect(within(drawer).queryByLabelText(/查看 确认单\.docx/)).not.toBeInTheDocument();
    expect(drawer.querySelectorAll('.record-thumb').length).toBe(0);
  });

  it('图片附件仍显示在图片库里', async () => {
    window.api.db.query.mockImplementation(async (sql) => {
      if (sql.includes('FROM outsource_orders')) {
        return [
          { id: 1, contract_id: contractId, outsourcer: '施工单位A', order_date: '2026-06-20', remark: '', total_amount: 500, is_settled: 0 },
        ];
      }
      if (sql.startsWith('SELECT * FROM outsource_items')) return buildMockItems(1);
      if (sql.includes('SELECT * FROM attachments')) {
        return [
          { id: 3, source_type: 'outsource', source_id: 1, file_type: 'image', file_path: 'C:\\test\\photo.jpg', original_name: '现场照片.jpg' },
        ];
      }
      return [];
    });

    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('施工单位A'));
    fireEvent.click(screen.getByText('施工单位A'));
    await waitFor(() => screen.getByText(/外协详情/));
    // 图片区以缩略图呈现（文件名在缩略图的 title 上）
    const drawer = screen.getByText(/外协详情/).closest('.record-drawer-panel');
    const thumbs = drawer.querySelectorAll('.record-thumb');
    expect(thumbs.length).toBe(1);
    expect(thumbs[0].getAttribute('title')).toContain('现场照片');
  });

  it('混合附件里只有图片进入图片库', async () => {
    window.api.db.query.mockImplementation(async (sql) => {
      if (sql.includes('FROM outsource_orders')) {
        return [
          { id: 1, contract_id: contractId, outsourcer: '施工单位A', order_date: '2026-06-20', remark: '', total_amount: 500, is_settled: 0 },
        ];
      }
      if (sql.startsWith('SELECT * FROM outsource_items')) return buildMockItems(1);
      if (sql.includes('SELECT * FROM attachments')) {
        return [
          { id: 1, source_type: 'outsource', source_id: 1, file_type: 'pdf', file_path: 'C:\\test\\a.pdf', original_name: '确认单.pdf' },
          { id: 2, source_type: 'outsource', source_id: 1, file_type: 'word', file_path: 'C:\\test\\b.docx', original_name: '说明.docx' },
          { id: 3, source_type: 'outsource', source_id: 1, file_type: 'image', file_path: 'C:\\test\\c.jpg', original_name: '照片.jpg' },
        ];
      }
      return [];
    });

    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('施工单位A'));
    fireEvent.click(screen.getByText('施工单位A'));
    await waitFor(() => screen.getByText(/外协详情/));
    // 只有图片进了图片区
    const drawer = screen.getByText(/外协详情/).closest('.record-drawer-panel');
    const thumbs = drawer.querySelectorAll('.record-thumb');
    expect(thumbs.length).toBe(1);
  });

  // === Attachment: Image Tests ===

  it('详情抽屉里没有上传区（上传入口在新增/编辑弹窗）', async () => {
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('施工单位A'));
    fireEvent.click(screen.getByText('施工单位A'));
    await waitFor(() => screen.getByText(/外协详情/));
    const drawer = screen.getByText(/外协详情/).closest('.record-drawer-panel');
    expect(within(drawer).queryByTestId('drop-zone')).not.toBeInTheDocument();
    expect(within(drawer).queryByTestId('outsource-image-drop-zone')).not.toBeInTheDocument();
    expect(within(drawer).queryByText('+ 上传图片')).not.toBeInTheDocument();
  });

  it('有图片时显示缩略图', async () => {
    window.api.db.query.mockImplementation(async (sql) => {
      if (sql.includes('FROM outsource_orders')) {
        return [
          { id: 1, contract_id: contractId, outsourcer: '施工单位A', order_date: '2026-06-20', remark: '', total_amount: 500, is_settled: 0 },
        ];
      }
      if (sql.startsWith('SELECT * FROM outsource_items')) return buildMockItems(1);
      if (sql.includes('SELECT * FROM attachments')) {
        return [
          { id: 10, source_type: 'outsource', source_id: 1, file_type: 'image', file_path: 'C:\\test\\photo.jpg', original_name: 'photo.jpg' },
        ];
      }
      return [];
    });

    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('施工单位A'));
    fireEvent.click(screen.getByText('施工单位A'));
    await waitFor(() => screen.getByText(/外协详情/));
    const drawer = screen.getByText(/外协详情/).closest('.record-drawer-panel');
    expect(drawer.querySelector('[aria-label^="查看图片"]')).toBeTruthy();
    // 抽屉只读：没有删除图片的入口
    expect(drawer.querySelector('[data-testid^="thumb-delete-"]')).toBeNull();
  });

  // === Delete Tests ===

  it('删除外协记录清理附件并刷新列表', async () => {
    const onDataChange = jest.fn().mockResolvedValue();

    window.api.db.query.mockImplementation(async (sql) => {
      if (sql.includes('FROM outsource_orders')) {
        return [
          { id: 1, contract_id: contractId, outsourcer: '施工单位A', order_date: '2026-06-20', remark: '', total_amount: 500, is_settled: 0 },
        ];
      }
      if (sql.startsWith('SELECT * FROM outsource_items')) return buildMockItems(1);
      if (sql.includes('SELECT * FROM attachments')) {
        return [
          { id: 1, source_type: 'outsource', source_id: 1, file_type: 'image', file_path: 'C:\\test\\photo.jpg', original_name: 'photo.jpg' },
        ];
      }
      return [];
    });

    render(<OutsourceTab contractId={contractId} onDataChange={onDataChange} />);
    await waitFor(() => screen.getByText('施工单位A'));

    // 删除入口在列表操作列
    const row = screen.getByText('施工单位A').closest('tr');
    fireEvent.click(within(row).getByText('删除'));
    // 应用内确认弹窗：点「确认删除」才真的删
    await global.clickConfirmDialog('确认删除');
    await waitFor(() => {
      expect(window.api.file.deleteFile).toHaveBeenCalledWith('C:\\test\\photo.jpg');
      expect(window.api.db.run).toHaveBeenCalledWith(
        'DELETE FROM outsource_orders WHERE id = ?',
        [1]
      );
    });
  });

  // === Excel Import Tests ===

  it('从Excel导入追加到formLines', async () => {
    window.api.dialog.selectExcel.mockResolvedValue('C:\\test\\import.xlsx');
    window.api.excel.parseWorkbook.mockResolvedValue([
      ['类别', '项目名称', '规格型号', '单位', '数量', '单价', '金额', '备注'],
      ['设备安装费', '新设备', '型号A', '台', 10, 50, 500, '测试备注'],
    ]);
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('记录外协'));
    fireEvent.click(screen.getByText('记录外协'));
    await waitFor(() => screen.getByText('外协录入'));

    fireEvent.click(screen.getByText('从Excel导入'));
    await waitFor(() => {
      expect(window.api.dialog.selectExcel).toHaveBeenCalled();
      expect(window.api.excel.parseWorkbook).toHaveBeenCalledWith('C:\\test\\import.xlsx');
    });
  });

  // === Excel Export Tests ===

  it('导出走列表勾选（generateOutsourceDetail），抽屉里不再有导出入口', async () => {
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('施工单位A'));

    // 勾选一行 → 列表工具栏的「导出外协明细表」可点
    const table = screen.getByTestId('outsource-table');
    const box = table.querySelector('tbody input[type="checkbox"]');
    fireEvent.click(box);
    const exportBtn = screen.getByRole('button', { name: '导出外协明细表' });
    await waitFor(() => expect(exportBtn).not.toBeDisabled());
    fireEvent.click(exportBtn);
    await waitFor(() => {
      expect(window.api.excel.generateOutsourceDetail).toHaveBeenCalled();
    });
  });
});
