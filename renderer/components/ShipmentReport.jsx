import React, { useState, useEffect } from 'react';
import { getItemMarkerInfo } from '../utils/marker';

function formatCurrency(n) {
  return Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function formatQty(n) {
  return Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export default function ShipmentReport({ contractId, items }) {
  const [dates, setDates] = useState([]);
  const [dataMap, setDataMap] = useState({});
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    (async () => {
    const dateRows = await window.api.db.query(
      'SELECT DISTINCT record_date FROM shipments WHERE contract_id = ? ORDER BY record_date',
      [contractId]
    );
    const dateList = dateRows.map(r => r.record_date);
    setDates(dateList);

    const map = {};
    if (dateList.length > 0) {
      const rows = await window.api.db.query(
        `SELECT si.item_id, s.record_date, SUM(si.quantity) as quantity
         FROM shipment_items si JOIN shipments s ON si.shipment_id = s.id
         WHERE s.contract_id = ? GROUP BY si.item_id, s.record_date ORDER BY s.record_date`,
        [contractId]
      );
      rows.forEach(r => {
        const key = `${r.item_id}-${r.record_date}`;
        map[key] = r.quantity;
      });
    }
    setDataMap(map);
    })();
  }, [contractId]);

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

      // Build the column header: 7 fixed cols + N date cols + 3 summary cols.
      const header = ['序号', '设备名称', '规格型号', '单位', '合同量', '单价', '总价'];
      for (const d of dates) header.push(d);
      header.push('已发合计', '已发产值', '剩余');

      const rows = [header];

      // Per-item rows
      for (let idx = 0; idx < items.length; idx++) {
        const item = items[idx];
        const marker = getItemMarkerInfo(item.is_supplement);
        const displayName = marker.prefix + (item.name || item.category || '');
        let totalShipped = 0;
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
          if (qty > 0) totalShipped += qty;
          row.push(qty || '');
        }
        row.push(
          totalShipped,
          totalShipped > 0 ? Number((totalShipped * (item.unit_price || 0)).toFixed(2)) : '',
          Math.max(0, (item.quantity || 0) - totalShipped)
        );
        rows.push(row);
      }

      // Footer 合计 row — match on-screen totals exactly.
      const footer = ['合计', '', '', ''];
      footer.push(
        items.reduce((s, i) => s + (Number(i.quantity) || 0), 0),
        '',
        Number(items.reduce((s, i) => s + (Number(i.total_price) || 0), 0).toFixed(2))
      );
      // Per-date column totals show day value (qty * unit_price summed across items)
      for (const d of dates) {
        const dayValue = items.reduce(
          (sum, item) => sum + (dataMap[`${item.id}-${d}`] || 0) * (item.unit_price || 0),
          0
        );
        footer.push(Number(dayValue.toFixed(2)));
      }
      const grandValue = items.reduce((sum, item) => {
        const shipped = dates.reduce((s, d) => s + (dataMap[`${item.id}-${d}`] || 0), 0);
        return sum + shipped * (item.unit_price || 0);
      }, 0);
      const remainingValue = items.reduce((sum, item) => {
        const shipped = dates.reduce((s, d) => s + (dataMap[`${item.id}-${d}`] || 0), 0);
        return sum + Math.max(0, (item.quantity || 0) - shipped) * (item.unit_price || 0);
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
        sheets: [{ name: '发货报表', rows, widths }],
        defaultName: `${contractName}-发货报表.xlsx`,
      });
      if (result) await window.api.shell.openPath(result);
    } catch (e) {
      alert('导出发货报表失败: ' + (e.message || e));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div>
      <div className="toolbar">
        <div className="toolbar-right">
          <button className="btn" onClick={handleExportExcel} disabled={exporting}>
            {exporting ? '导出中...' : '导出Excel'}
          </button>
        </div>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ fontSize: 12, minWidth: 800 }}>
          <thead>
            <tr style={{ background: '#e3f2fd' }}>
              <th style={{ textAlign: 'center', width: 32 }}>序号</th>
              <th style={{ width: 110 }}>设备名称</th>
              <th style={{ width: 80 }}>规格型号</th>
              <th style={{ textAlign: 'center', width: 32 }}>单位</th>
              <th style={{ textAlign: 'center', width: 42 }}>合同量</th>
              <th style={{ textAlign: 'center', width: 48 }}>单价</th>
              <th style={{ textAlign: 'center', width: 55 }}>总价</th>
              {dates.map(d => (
                <th key={d} style={{ textAlign: 'center', width: 50 }}>{d}</th>
              ))}
              <th style={{ textAlign: 'center', width: 50 }}>已发合计</th>
              <th style={{ textAlign: 'center', width: 55 }}>已发产值</th>
              <th style={{ textAlign: 'center', width: 42 }}>剩余</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, idx) => {
              let totalShipped = 0;
              return (
                <tr key={item.id} style={idx % 2 === 0 ? { background: '#f9f9f9' } : undefined}>
                  <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                  <td>{item.name}</td>
                  <td style={{ color: '#888' }}>{item.spec}</td>
                  <td style={{ textAlign: 'center' }}>{item.unit}</td>
                  <td style={{ textAlign: 'center' }}>{item.quantity}</td>
                  <td style={{ textAlign: 'center' }}>{formatCurrency(item.unit_price)}</td>
                  <td style={{ textAlign: 'center' }}>{formatCurrency(item.total_price)}</td>
                  {dates.map(d => {
                    const qty = dataMap[`${item.id}-${d}`] || 0;
                    if (qty > 0) totalShipped += qty;
                    return (
                      <td key={d} style={{ textAlign: 'center', fontWeight: qty ? 600 : undefined }}>
                        {qty || ''}
                      </td>
                    );
                  })}
                  <td style={{ textAlign: 'center', fontWeight: 600 }}>{totalShipped || 0}</td>
                  <td style={{ textAlign: 'center' }}>{totalShipped > 0 ? formatCurrency(totalShipped * item.unit_price) : '-'}</td>
                  <td style={{ textAlign: 'center', color: totalShipped >= item.quantity ? '#888' : '#1565c0' }}>
                    {Math.max(0, item.quantity - totalShipped) || 0}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr style={{ background: '#fff8e1', fontWeight: 600 }}>
              <td colSpan={4} style={{ textAlign: 'right' }}>合计</td>
              <td style={{ textAlign: 'center' }}>{items.reduce((s, i) => s + i.quantity, 0)}</td>
              <td></td>
              <td style={{ textAlign: 'center' }}>{formatCurrency(items.reduce((s, i) => s + i.total_price, 0))}</td>
              {dates.map(d => {
                const dayValue = items.reduce((sum, item) => sum + (dataMap[`${item.id}-${d}`] || 0) * item.unit_price, 0);
                return <td key={d} style={{ textAlign: 'center' }}>{formatCurrency(dayValue)}</td>;
              })}
              {(() => {
                const grandValue = items.reduce((sum, item) => {
                  const shipped = dates.reduce((s, d) => s + (dataMap[`${item.id}-${d}`] || 0), 0);
                  return sum + shipped * item.unit_price;
                }, 0);
                const remainingValue = items.reduce((sum, item) => {
                  const shipped = dates.reduce((s, d) => s + (dataMap[`${item.id}-${d}`] || 0), 0);
                  return sum + Math.max(0, item.quantity - shipped) * item.unit_price;
                }, 0);
                return (
                  <>
                    <td style={{ textAlign: 'center' }}>{formatCurrency(grandValue)}</td>
                    <td style={{ textAlign: 'center' }}>{formatCurrency(grandValue)}</td>
                    <td style={{ textAlign: 'center' }}>{formatCurrency(remainingValue)}</td>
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
