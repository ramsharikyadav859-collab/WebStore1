import { useMemo, useState } from 'react';
import { BarChart3, Download, FileSpreadsheet, FileText } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { exportToCSV, exportToExcel, exportToPDF } from '../utils/exportReports';
import { formatIndianDate, formatINR, formatQty, getTodayISO } from '../utils/formatters';

type ReportType =
  | 'daily_stock'
  | 'monthly_inventory'
  | 'purchase'
  | 'consumption'
  | 'wastage'
  | 'supplier_comparison'
  | 'price_hike'
  | 'stock_valuation'
  | 'low_stock';

export function ReportsPage() {
  const {
    hotel,
    items,
    purchases,
    stockTransactions,
    dailyStock,
    supplierPrices,
    priceHistory,
    t,
  } = useApp();

  const [reportType, setReportType] = useState<ReportType>('daily_stock');
  const [selectedDate, setSelectedDate] = useState(getTodayISO());
  const [selectedMonth, setSelectedMonth] = useState(getTodayISO().slice(0, 7));

  const reportTabs: Array<{ id: ReportType; label: string }> = [
    { id: 'daily_stock', label: 'Daily Stock Report' },
    { id: 'monthly_inventory', label: 'Monthly Inventory Report' },
    { id: 'purchase', label: 'Purchase Report' },
    { id: 'consumption', label: 'Consumption Report' },
    { id: 'wastage', label: 'Wastage Report' },
    { id: 'supplier_comparison', label: 'Supplier Comparison' },
    { id: 'price_hike', label: 'Price Hike Report' },
    { id: 'stock_valuation', label: 'Stock Valuation Report' },
    { id: 'low_stock', label: 'Low-Stock Report' },
  ];

  const reportData = useMemo(() => {
    const hotelName = hotel?.name || 'The Grand Aurum Palace';
    switch (reportType) {
      case 'daily_stock': {
        const rows = dailyStock
          .filter((d) => d.date === selectedDate)
          .map((d) => [
            formatIndianDate(d.date),
            d.itemName,
            d.unit,
            formatQty(d.openingStock),
            formatQty(d.received),
            formatQty(d.purchased),
            formatQty(d.consumed),
            formatQty(d.wastage),
            formatQty(d.closingStock),
            d.isConfirmed ? 'Confirmed' : 'Draft',
          ]);
        return {
          title: `${hotelName} — Daily Stock Report`,
          subtitle: `Register Date: ${formatIndianDate(selectedDate)}`,
          fileName: `daily_stock_${selectedDate}`,
          columns: ['Date', 'Item', 'Unit', 'Opening', 'Received', 'Purchased', 'Consumed', 'Wastage', 'Closing', 'Status'],
          rows,
        };
      }
      case 'monthly_inventory': {
        const monthTx = stockTransactions.filter((tx) => tx.transactionDate.startsWith(selectedMonth));
        const rows = items.map((it) => {
          const added = monthTx
            .filter((tx) => tx.itemId === it.itemId && (tx.type === 'stock_in' || tx.type === 'purchase'))
            .reduce((s, tx) => s + tx.quantity, 0);
          const used = monthTx
            .filter((tx) => tx.itemId === it.itemId && (tx.type === 'stock_out' || tx.type === 'wastage'))
            .reduce((s, tx) => s + tx.quantity, 0);
          return [
            it.itemCode,
            it.name,
            it.categoryName,
            it.unit,
            formatQty(it.openingStock),
            formatQty(added),
            formatQty(used),
            formatQty(it.currentStock),
            formatINR(it.currentStock * (it.lastPurchaseRate || it.currentMarketRate)),
          ];
        });
        return {
          title: `${hotelName} — Monthly Inventory Report`,
          subtitle: `Month: ${selectedMonth}`,
          fileName: `monthly_inventory_${selectedMonth}`,
          columns: ['Code', 'Item', 'Category', 'Unit', 'Opening', 'Month In', 'Month Out', 'Closing', 'Value (INR)'],
          rows,
        };
      }
      case 'purchase': {
        const rows = purchases
          .filter((p) => p.purchaseDate.startsWith(selectedMonth))
          .map((p) => [
            formatIndianDate(p.purchaseDate),
            p.invoiceNumber,
            p.supplierName,
            p.itemCount,
            formatINR(p.subtotal),
            formatINR(p.discountAmount),
            formatINR(p.gstAmount),
            formatINR(p.totalAmount),
            p.paymentStatus.toUpperCase(),
            p.status.toUpperCase(),
          ]);
        return {
          title: `${hotelName} — Purchase Report`,
          subtitle: `Month: ${selectedMonth}`,
          fileName: `purchase_report_${selectedMonth}`,
          columns: ['Date', 'Invoice #', 'Supplier', 'Items', 'Subtotal', 'Discount', 'GST', 'Total (INR)', 'Payment', 'Status'],
          rows,
        };
      }
      case 'consumption': {
        const rows = stockTransactions
          .filter((tx) => tx.type === 'stock_out' && tx.transactionDate.startsWith(selectedMonth))
          .map((tx) => [
            formatIndianDate(tx.transactionDate),
            tx.itemName,
            tx.department || 'Main Kitchen',
            `${formatQty(tx.quantity)} ${tx.unit}`,
            formatINR(tx.unitRate),
            formatINR(tx.totalValue),
            tx.createdByName,
          ]);
        return {
          title: `${hotelName} — Kitchen Consumption Report`,
          subtitle: `Month: ${selectedMonth}`,
          fileName: `consumption_report_${selectedMonth}`,
          columns: ['Date', 'Item', 'Department', 'Quantity', 'Rate (INR)', 'Value (INR)', 'Staff'],
          rows,
        };
      }
      case 'wastage': {
        const rows = stockTransactions
          .filter((tx) => tx.type === 'wastage' && tx.transactionDate.startsWith(selectedMonth))
          .map((tx) => [
            formatIndianDate(tx.transactionDate),
            tx.itemName,
            tx.department || 'Main Kitchen',
            `${formatQty(tx.quantity)} ${tx.unit}`,
            formatINR(tx.totalValue),
            tx.remarks || '—',
            tx.createdByName,
          ]);
        return {
          title: `${hotelName} — Wastage Report`,
          subtitle: `Month: ${selectedMonth}`,
          fileName: `wastage_report_${selectedMonth}`,
          columns: ['Date', 'Item', 'Department', 'Wastage Qty', 'Loss Value (INR)', 'Reason', 'Staff'],
          rows,
        };
      }
      case 'supplier_comparison': {
        const rows = supplierPrices.map((sp) => [
          sp.itemName,
          sp.supplierName,
          sp.quotedUnit,
          formatINR(sp.quotedRate),
          `${sp.gstPct}%`,
          formatINR(sp.normalizedRateExclGst),
          formatINR(sp.normalizedRateInclGst),
          formatIndianDate(sp.effectiveDate),
        ]);
        return {
          title: `${hotelName} — Supplier Price Comparison Report`,
          subtitle: `Generated on ${formatIndianDate(getTodayISO())}`,
          fileName: `supplier_comparison_${getTodayISO()}`,
          columns: ['Item', 'Supplier', 'Quoted Pack', 'Quoted Rate', 'GST %', 'Base Excl. GST', 'Base Incl. GST', 'Effective Date'],
          rows,
        };
      }
      case 'price_hike': {
        const rows = priceHistory.map((ph) => [
          formatIndianDate(ph.changeDate),
          ph.itemName,
          ph.supplierName,
          formatINR(ph.previousPrice),
          formatINR(ph.newPrice),
          formatINR(ph.amountIncreased),
          `${ph.percentageIncreased.toFixed(2)}%`,
          ph.isAlertTriggered ? 'ALERT (>5%)' : 'Normal',
          ph.reason || '—',
        ]);
        return {
          title: `${hotelName} — Price Hike History Report`,
          subtitle: `Generated on ${formatIndianDate(getTodayISO())}`,
          fileName: `price_hike_report_${getTodayISO()}`,
          columns: ['Date', 'Item', 'Supplier', 'Prev Rate', 'New Rate', 'Diff (INR)', 'Diff %', 'Flag', 'Reason'],
          rows,
        };
      }
      case 'stock_valuation': {
        const rows = items
          .filter((i) => i.isActive)
          .map((i) => {
            const rate = i.lastPurchaseRate || i.currentMarketRate;
            return [
              i.itemCode,
              i.name,
              i.categoryName,
              `${formatQty(i.currentStock)} ${i.unit}`,
              formatINR(rate),
              formatINR(i.currentStock * rate),
            ];
          });
        return {
          title: `${hotelName} — Stock Valuation Report`,
          subtitle: `As of ${formatIndianDate(getTodayISO())}`,
          fileName: `stock_valuation_${getTodayISO()}`,
          columns: ['Code', 'Item', 'Category', 'Current Stock', 'Unit Rate (INR)', 'Total Value (INR)'],
          rows,
        };
      }
      case 'low_stock': {
        const rows = items
          .filter((i) => i.isActive && i.currentStock <= i.minimumStock)
          .map((i) => {
            const shortfall = Math.max(0, i.minimumStock - i.currentStock);
            return [
              i.itemCode,
              i.name,
              `${formatQty(i.currentStock)} ${i.unit}`,
              `${formatQty(i.minimumStock)} ${i.unit}`,
              `${formatQty(shortfall)} ${i.unit}`,
              i.preferredSupplierName || 'Unassigned',
              formatINR(shortfall * (i.lastPurchaseRate || i.currentMarketRate)),
            ];
          });
        return {
          title: `${hotelName} — Low-Stock & Reorder Report`,
          subtitle: `As of ${formatIndianDate(getTodayISO())}`,
          fileName: `low_stock_report_${getTodayISO()}`,
          columns: ['Code', 'Item', 'Current', 'Minimum', 'Shortfall', 'Preferred Supplier', 'Est. Reorder Cost'],
          rows,
        };
      }
    }
  }, [reportType, selectedDate, selectedMonth, hotel, items, purchases, stockTransactions, dailyStock, supplierPrices, priceHistory]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-amber-600 dark:text-amber-400" />
            {t.nav.reports}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Generate and export operational, financial, and audit reports in Excel, PDF, and CSV formats.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={reportData.rows.length === 0}
            onClick={() => exportToCSV(reportData)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            {t.common.exportCsv}
          </button>
          <button
            type="button"
            disabled={reportData.rows.length === 0}
            onClick={() => exportToExcel(reportData)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg disabled:opacity-40"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            {t.common.exportExcel}
          </button>
          <button
            type="button"
            disabled={reportData.rows.length === 0}
            onClick={() => exportToPDF(reportData)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-900 dark:bg-amber-600 text-white rounded-lg hover:opacity-90 disabled:opacity-40"
          >
            <FileText className="w-3.5 h-3.5" />
            {t.common.exportPdf}
          </button>
        </div>
      </div>

      {/* Report Selector Tabs & Period Picker */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {reportTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setReportType(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                reportType === tab.id
                  ? 'bg-slate-900 text-white dark:bg-amber-600'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {(reportType === 'daily_stock' ||
          reportType === 'monthly_inventory' ||
          reportType === 'purchase' ||
          reportType === 'consumption' ||
          reportType === 'wastage') && (
          <div className="flex items-center gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
            {reportType === 'daily_stock' ? (
              <>
                <span className="text-slate-500">Select Register Date:</span>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="px-3 py-1.5 font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </>
            ) : (
              <>
                <span className="text-slate-500">Select Month:</span>
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="px-3 py-1.5 font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
                />
              </>
            )}
          </div>
        )}
      </div>

      {/* Report Preview Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold">{reportData.title}</h2>
            <p className="text-xs text-slate-500">{reportData.subtitle}</p>
          </div>
          <span className="font-mono tabular-nums text-xs text-slate-500">{reportData.rows.length} rows</span>
        </div>
        {reportData.rows.length === 0 ? (
          <p className="p-10 text-center text-xs text-slate-500">
            No records match this report period yet.
          </p>
        ) : (
          <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                <tr>
                  {reportData.columns.map((col) => (
                    <th key={col} className="px-4 py-3 font-semibold whitespace-nowrap">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {reportData.rows.map((r, rIdx) => (
                  <tr key={rIdx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    {r.map((cell, cIdx) => (
                      <td key={cIdx} className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
