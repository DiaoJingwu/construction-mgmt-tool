import React, { useState, useEffect } from 'react';

function formatCurrency(n) {
  return Number(n || 0).toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export default function InstallReport({ contractId, items }) {
  const [dates, setDates] = useState([]);
  const [dataMap, setDataMap] = useState({});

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

  return (
    <div>
      <div className="toolbar">
        <div className="toolbar-right">
          <button className="btn">导出Excel</button>
        </div>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ fontSize: 12, minWidth: 750 }}>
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
              <th style={{ textAlign: 'center', width: 50 }}>已装合计</th>
              <th style={{ textAlign: 'center', width: 55 }}>已装产值</th>
              <th style={{ textAlign: 'center', width: 42 }}>剩余</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, idx) => {
              let totalInstalled = 0;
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
                    if (qty > 0) totalInstalled += qty;
                    return (
                      <td key={d} style={{ textAlign: 'center', fontWeight: qty ? 600 : undefined }}>
                        {qty || ''}
                      </td>
                    );
                  })}
                  <td style={{ textAlign: 'center', fontWeight: 600 }}>{totalInstalled || 0}</td>
                  <td style={{ textAlign: 'center' }}>{totalInstalled > 0 ? formatCurrency(totalInstalled * item.unit_price) : '-'}</td>
                  <td style={{ textAlign: 'center', color: totalInstalled >= item.quantity ? '#888' : '#1565c0' }}>
                    {Math.max(0, item.quantity - totalInstalled) || 0}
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
                  const installed = dates.reduce((s, d) => s + (dataMap[`${item.id}-${d}`] || 0), 0);
                  return sum + installed * item.unit_price;
                }, 0);
                const remainingValue = items.reduce((sum, item) => {
                  const installed = dates.reduce((s, d) => s + (dataMap[`${item.id}-${d}`] || 0), 0);
                  return sum + Math.max(0, item.quantity - installed) * item.unit_price;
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
