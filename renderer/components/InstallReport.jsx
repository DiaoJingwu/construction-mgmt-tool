import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import Button from './ui/Button';
import TextField from './ui/TextField';
import { getItemDisplayName } from '../utils/marker';
import { IconSearch } from './Icons';

function formatCurrency(n) {
  return Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

// 冻结列（序号 / 设备名称）的声明宽度。
// 实际渲染宽度由 DOM 实测后回填，用于「设备名称」列的 sticky 偏移，
// 避免手写像素偏移在窄屏 / 缩放下错位。
const SEQ_COL_WIDTH = 48;
const NAME_COL_WIDTH = 132;

// 表头固定：随 .matrix-wrap 纵向滚动停在顶部。
const HEAD_STICKY = { position: 'sticky', top: 0 };
// 冻结列：横向滚动时留在左侧（left 偏移由实测宽度决定）。
const FROZEN_SEQ = { position: 'sticky', left: 0 };

export default function InstallReport({ contractId, items }) {
  const [dates, setDates] = useState([]);
  const [dataMap, setDataMap] = useState({});
  const [exporting, setExporting] = useState(false);
  const [filter, setFilter] = useState('');
  const [seqColWidth, setSeqColWidth] = useState(SEQ_COL_WIDTH);
  const wrapRef = useRef(null);

  useEffect(() => {
    (async () => {
    const dateRows = await window.api.db.query(
      'SELECT DISTINCT record_date FROM installations WHERE contract_id = ? ORDER BY record_date',
      [contractId]
    );
    const dateList = dateRows.map(r => r.record_date);
    setDates(dateList);

    const qtyMap = {};
    if (dateList.length > 0) {
      const rows = await window.api.db.query(
        `SELECT ii.item_id, i.record_date, SUM(ii.quantity) as quantity
         FROM installation_items ii JOIN installations i ON ii.installation_id = i.id
         WHERE i.contract_id = ? GROUP BY ii.item_id, i.record_date ORDER BY i.record_date`,
        [contractId]
      );
      rows.forEach(r => {
        const key = `${r.item_id}-${r.record_date}`;
        qtyMap[key] = r.quantity;
      });
    }
    setDataMap(qtyMap);
    })();
  }, [contractId]);

  // 按设备名称筛选：匹配「带 外:/补: 前缀的显示名」，
  // 因此输入「网线」能命中「外:网线」，输入「外:」也能只筛出合同外项。
  const visibleItems = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return items;
    return items.filter(item => getItemDisplayName(item).toLowerCase().includes(q));
  }, [items, filter]);

  // 实测「序号」列实际渲染宽度 → 作为「设备名称」列 sticky 偏移，保证两列严丝合缝。
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const measure = () => {
      const seqCell = el.querySelector('thead th');
      if (!seqCell) return;
      const width = Math.round(seqCell.getBoundingClientRect().width);
      if (width > 0) setSeqColWidth(prev => (prev === width ? prev : width));
    };
    measure();
    window.addEventListener('resize', measure);
    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(el);
    }
    return () => {
      window.removeEventListener('resize', measure);
      if (ro) ro.disconnect();
    };
  }, [items, dates.length]);

  const handleExportExcel = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      // Fetch contract name for the default save filename (same pattern as
      // ShipmentsTab.handleDownloadTemplate / InstallationsTab.handleDownloadTemplate).
      const [contractRow] = await window.api.db.query(
        'SELECT name FROM contracts WHERE id = ?', [contractId]
      );
      const contractName = contractRow?.name || '未命名合同';

      // 导出口径 = 当前可见（筛选后）数据，与屏幕上的合计行保持一致。
      const exportItems = visibleItems;

      // Build the column header: 7 fixed cols + N date cols + 3 summary cols.
      const header = ['序号', '设备名称', '规格型号', '单位', '合同量', '单价', '总价'];
      for (const d of dates) header.push(d);
      header.push('已装合计', '已装产值', '剩余');

      const rows = [header];

      // Per-item rows
      for (let idx = 0; idx < exportItems.length; idx++) {
        const item = exportItems[idx];
        const displayName = getItemDisplayName(item);
        let totalInstalled = 0;
        const row = [
          idx + 1,
          displayName,
          item.spec || '',
          item.unit || '',
          item.quantity,
          Number(item.unit_price || 0),
          Number(item.total_price || 0),
        ];
        for (const d of dates) {
          const qty = dataMap[`${item.id}-${d}`] || 0;
          if (qty > 0) totalInstalled += qty;
          row.push(qty || '');
        }
        row.push(
          totalInstalled,
          totalInstalled > 0 ? Number((totalInstalled * (item.unit_price || 0)).toFixed(2)) : '',
          Math.max(0, (item.quantity || 0) - totalInstalled)
        );
        rows.push(row);
      }

      // Footer 合计 row — match on-screen totals exactly.
      const footer = ['合计', '', '', ''];
      footer.push(
        exportItems.reduce((s, i) => s + (Number(i.quantity) || 0), 0),
        '',
        Number(exportItems.reduce((s, i) => s + (Number(i.total_price) || 0), 0).toFixed(2))
      );
      // Per-date column totals show day value (qty * unit_price summed across items)
      for (const d of dates) {
        const dayValue = exportItems.reduce(
          (sum, item) => sum + (dataMap[`${item.id}-${d}`] || 0) * (item.unit_price || 0),
          0
        );
        footer.push(Number(dayValue.toFixed(2)));
      }
      const grandValue = exportItems.reduce((sum, item) => {
        const installed = dates.reduce((s, d) => s + (dataMap[`${item.id}-${d}`] || 0), 0);
        return sum + installed * (item.unit_price || 0);
      }, 0);
      const remainingValue = exportItems.reduce((sum, item) => {
        const installed = dates.reduce((s, d) => s + (dataMap[`${item.id}-${d}`] || 0), 0);
        return sum + Math.max(0, (item.quantity || 0) - installed) * (item.unit_price || 0);
      }, 0);
      footer.push(
        Number(grandValue.toFixed(2)),
        Number(grandValue.toFixed(2)),
        Number(remainingValue.toFixed(2))
      );
      rows.push(footer);

      // Column widths sized to match the on-screen table.
      const widths = [
        { wch: 6 }, { wch: 18 }, { wch: 14 }, { wch: 6 },
        { wch: 8 }, { wch: 10 }, { wch: 12 },
      ];
      for (let i = 0; i < dates.length; i++) widths.push({ wch: 12 });
      widths.push({ wch: 10 }, { wch: 12 }, { wch: 8 });

      const result = await window.api.excel.generateWorkbook({
        sheets: [{ name: '安装报表', rows, widths }],
        defaultName: `${contractName}-安装报表.xlsx`,
      });
      if (result) await window.api.shell.openPath(result);
    } catch (e) {
      alert('导出安装报表失败: ' + (e.message || e));
    } finally {
      setExporting(false);
    }
  };

  const totalCols = 7 + dates.length + 3;

  return (
    <div>
      <div className="toolbar matrix-toolbar">
        <div className="toolbar-left">
          <div className="matrix-filter">
            <IconSearch size={14} />
            <TextField
              label="按设备名称筛选"
              hideLabel
              className="matrix-filter-input"
              placeholder="按设备名称筛选"
              value={filter}
              onChange={e => setFilter(e.target.value)}
            />
            {filter ? (
              <Button size="sm" className="matrix-filter-clear" onClick={() => setFilter('')}>
                清空
              </Button>
            ) : null}
          </div>
          {filter.trim() ? (
            <span className="cell-muted matrix-filter-count">
              显示 {visibleItems.length} / {items.length} 项
            </span>
          ) : null}
        </div>
        <div className="toolbar-right">
          <span className="cell-muted matrix-export-scope">
            导出范围：{filter.trim() ? `当前筛选（${visibleItems.length} 项）` : `全部（${items.length} 项）`}
          </span>
          <Button onClick={handleExportExcel} disabled={exporting}>
            {exporting ? '导出中...' : '导出Excel'}
          </Button>
        </div>
      </div>
      <div className="matrix-wrap" ref={wrapRef}>
        <table className="matrix-table">
          <thead>
            <tr>
              <th className="matrix-col-seq" style={{ ...HEAD_STICKY, ...FROZEN_SEQ, width: SEQ_COL_WIDTH }}>序号</th>
              <th className="matrix-col-name" style={{ ...HEAD_STICKY, position: 'sticky', left: seqColWidth, width: NAME_COL_WIDTH }}>设备名称</th>
              <th style={{ ...HEAD_STICKY, width: 80 }}>规格型号</th>
              <th style={{ ...HEAD_STICKY, width: 32 }}>单位</th>
              <th style={{ ...HEAD_STICKY, width: 42 }}>合同量</th>
              <th style={{ ...HEAD_STICKY, width: 48 }}>单价</th>
              <th style={{ ...HEAD_STICKY, width: 55 }}>总价</th>
              {dates.map(d => (
                <th key={d} style={{ ...HEAD_STICKY, width: 50 }}>{d}</th>
              ))}
              <th style={{ ...HEAD_STICKY, width: 50 }}>已装合计</th>
              <th style={{ ...HEAD_STICKY, width: 55 }}>已装产值</th>
              <th style={{ ...HEAD_STICKY, width: 42 }}>剩余</th>
            </tr>
          </thead>
          <tbody>
            {visibleItems.length === 0 ? (
              <tr>
                <td colSpan={totalCols} className="cell-muted matrix-empty-row">没有匹配的设备</td>
              </tr>
            ) : visibleItems.map((item, idx) => {
              let totalInstalled = 0;
              const displayName = getItemDisplayName(item);
              return (
                <tr key={item.id}>
                  <td className="matrix-col-seq" style={FROZEN_SEQ}>{idx + 1}</td>
                  <td className="matrix-col-name cell-name cell-ellipsis" style={{ position: 'sticky', left: seqColWidth }} title={displayName}>{displayName}</td>
                  <td className="cell-muted cell-ellipsis" title={item.spec || ''}>{item.spec}</td>
                  <td>{item.unit}</td>
                  <td>{item.quantity}</td>
                  <td>{formatCurrency(item.unit_price)}</td>
                  <td>{formatCurrency(item.total_price)}</td>
                  {dates.map(d => {
                    const qty = dataMap[`${item.id}-${d}`] || 0;
                    if (qty > 0) totalInstalled += qty;
                    return (
                      <td key={d} className={qty ? 'cell-strong' : undefined}>
                        {qty || ''}
                      </td>
                    );
                  })}
                  <td className="cell-strong">{totalInstalled || 0}</td>
                  <td>{totalInstalled > 0 ? formatCurrency(totalInstalled * item.unit_price) : '-'}</td>
                  <td className={totalInstalled >= item.quantity ? 'cell-muted' : 'cell-info'}>
                    {Math.max(0, item.quantity - totalInstalled) || 0}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={4} style={{ textAlign: 'right' }}>合计</td>
              <td>{visibleItems.reduce((s, i) => s + i.quantity, 0)}</td>
              <td></td>
              <td>{formatCurrency(visibleItems.reduce((s, i) => s + i.total_price, 0))}</td>
              {dates.map(d => {
                const dayValue = visibleItems.reduce((sum, item) => sum + (dataMap[`${item.id}-${d}`] || 0) * item.unit_price, 0);
                return <td key={d}>{formatCurrency(dayValue)}</td>;
              })}
              {(() => {
                const grandValue = visibleItems.reduce((sum, item) => {
                  const installed = dates.reduce((s, d) => s + (dataMap[`${item.id}-${d}`] || 0), 0);
                  return sum + installed * item.unit_price;
                }, 0);
                const remainingValue = visibleItems.reduce((sum, item) => {
                  const installed = dates.reduce((s, d) => s + (dataMap[`${item.id}-${d}`] || 0), 0);
                  return sum + Math.max(0, (item.quantity || 0) - installed) * item.unit_price;
                }, 0);
                return (
                  <>
                    <td>{formatCurrency(grandValue)}</td>
                    <td>{formatCurrency(grandValue)}</td>
                    <td>{formatCurrency(remainingValue)}</td>
                  </>
                );
              })()}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
