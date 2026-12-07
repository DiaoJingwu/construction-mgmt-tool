/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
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

  it('卡片显示项数和金额', async () => {
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => {
      expect(screen.getByText(/1 项/)).toBeInTheDocument();
    });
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

  it('详情模态框渲染4个section（明细/结算/确认单/图片库）', async () => {
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('施工单位A'));
    fireEvent.click(screen.getByText('施工单位A'));
    await waitFor(() => screen.getByText(/外协详情/));
    expect(screen.getByText(/费用明细/)).toBeInTheDocument();
    expect(screen.getByText(/结算状态/)).toBeInTheDocument();
    expect(screen.getByText(/确认单/)).toBeInTheDocument();
    expect(screen.getByText(/图片库/)).toBeInTheDocument();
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
    expect(screen.getByText('设备1')).toBeInTheDocument();
    expect(screen.getByText('备注1')).toBeInTheDocument();
  });

  it('详情模态框有导出Excel按钮', async () => {
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('施工单位A'));
    fireEvent.click(screen.getByText('施工单位A'));
    await waitFor(() => screen.getByText(/外协详情/));
    expect(screen.getByText('导出Excel')).toBeInTheDocument();
  });

  it('详情模态框 ✕ 关闭按钮关闭弹窗', async () => {
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('施工单位A'));
    fireEvent.click(screen.getByText('施工单位A'));
    await waitFor(() => screen.getByText(/外协详情/));
    fireEvent.click(screen.getByRole('button', { name: '✕' }));
    await waitFor(() => {
      expect(screen.queryByText(/外协详情/)).not.toBeInTheDocument();
    });
  });

  // === Settlement Toggle Tests ===

  it('未结算时显示确认结算按钮', async () => {
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('施工单位A'));
    fireEvent.click(screen.getByText('施工单位A'));
    await waitFor(() => screen.getByText(/外协详情/));
    expect(screen.getByText('💰 确认结算')).toBeInTheDocument();
  });

  it('点击确认结算切换状态', async () => {
    window.confirm = jest.fn(() => true);

    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('施工单位A'));
    fireEvent.click(screen.getByText('施工单位A'));
    await waitFor(() => screen.getByText(/外协详情/));

    fireEvent.click(screen.getByText('💰 确认结算'));
    await waitFor(() => {
      expect(window.api.db.run).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE outsource_orders SET is_settled'),
        expect.any(Array)
      );
    });
  });

  it('已结算时显示取消结算按钮', async () => {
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
    expect(screen.getByText('取消结算')).toBeInTheDocument();
  });

  // === Attachment: Confirmation Tests ===

  it('无确认附件时显示上传按钮', async () => {
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('施工单位A'));
    fireEvent.click(screen.getByText('施工单位A'));
    await waitFor(() => screen.getByText(/外协详情/));
    expect(screen.getByText(/上传确认附件/)).toBeInTheDocument();
  });

  it('有PDF附件时显示文件名和添加更多', async () => {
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
        ];
      }
      return [];
    });

    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('施工单位A'));
    fireEvent.click(screen.getByText('施工单位A'));
    await waitFor(() => screen.getByText(/外协详情/));
    expect(screen.getByText(/确认单\.pdf/)).toBeInTheDocument();
    expect(screen.getByText('查看')).toBeInTheDocument();
    expect(screen.getByText(/添加更多/)).toBeInTheDocument();
  });

  it('有Word附件时同样显示', async () => {
    window.api.db.query.mockImplementation(async (sql) => {
      if (sql.includes('FROM outsource_orders')) {
        return [
          { id: 1, contract_id: contractId, outsourcer: '施工单位A', order_date: '2026-06-20', remark: '', total_amount: 500, is_settled: 0 },
        ];
      }
      if (sql.startsWith('SELECT * FROM outsource_items')) return buildMockItems(1);
      if (sql.includes('SELECT * FROM attachments')) {
        return [
          { id: 2, source_type: 'outsource', source_id: 1, file_type: 'word', file_path: 'C:\\test\\confirm.docx', original_name: '确认单.docx' },
        ];
      }
      return [];
    });

    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('施工单位A'));
    fireEvent.click(screen.getByText('施工单位A'));
    await waitFor(() => screen.getByText(/外协详情/));
    expect(screen.getByText(/确认单\.docx/)).toBeInTheDocument();
  });

  it('有图片附件时同样显示', async () => {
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
    expect(screen.getByText(/现场照片\.jpg/)).toBeInTheDocument();
  });

  it('多个混合附件同时显示', async () => {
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
    expect(screen.getByText(/确认单\.pdf/)).toBeInTheDocument();
    expect(screen.getByText(/说明\.docx/)).toBeInTheDocument();
    expect(screen.getByText(/照片\.jpg/)).toBeInTheDocument();
    const deleteButtons = screen.getAllByText('删除');
    expect(deleteButtons.length).toBeGreaterThanOrEqual(3);
  });

  // === Attachment: Image Tests ===

  it('图片库显示拖拽区域', async () => {
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('施工单位A'));
    fireEvent.click(screen.getByText('施工单位A'));
    await waitFor(() => screen.getByText(/外协详情/));
    expect(screen.getByTestId('drop-zone')).toBeInTheDocument();
    // 上传入口已合并到拖拽区（单独的「+ 上传图片」按钮已移除），拖拽区本身可点击
    expect(screen.queryByText('+ 上传图片')).not.toBeInTheDocument();
    expect(screen.getByTestId('drop-zone')).toHaveAttribute('role', 'button');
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
    expect(screen.getByTestId('thumbnail-10')).toBeInTheDocument();
    expect(screen.getByTestId('thumb-delete-10')).toBeInTheDocument();
  });

  // === Delete Tests ===

  it('删除外协记录清理附件并关闭弹窗', async () => {
    window.confirm = jest.fn(() => true);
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
    fireEvent.click(screen.getByText('施工单位A'));
    await waitFor(() => screen.getByText(/外协详情/));

    fireEvent.click(screen.getByText('删除外协记录'));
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
    window.confirm = jest.fn(() => true);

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

  it('导出Excel调用generateWorkbook', async () => {
    render(<OutsourceTab contractId={contractId} />);
    await waitFor(() => screen.getByText('施工单位A'));
    fireEvent.click(screen.getByText('施工单位A'));
    await waitFor(() => screen.getByText(/外协详情/));

    fireEvent.click(screen.getByText('导出Excel'));
    await waitFor(() => {
      expect(window.api.excel.generateWorkbook).toHaveBeenCalled();
      const callArg = window.api.excel.generateWorkbook.mock.calls[0][0];
      expect(callArg.sheets[0].rows[0]).toEqual(['类别', '项目名称', '数量', '单价', '金额', '规格型号', '单位', '备注']);
      expect(callArg.defaultName).toContain('施工单位A');
    });
  });
});
