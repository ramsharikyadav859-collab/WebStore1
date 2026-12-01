import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

export interface ReportExportPayload {
  title: string;
  subtitle: string;
  fileName: string;
  columns: string[];
  rows: (string | number)[][];
}

export function exportToCSV(payload: ReportExportPayload): void {
  const escapeCell = (cell: string | number) => {
    const str = String(cell ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [
    payload.columns.map(escapeCell).join(','),
    ...payload.rows.map((r) => r.map(escapeCell).join(',')),
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${payload.fileName}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportToExcel(payload: ReportExportPayload): void {
  const aoa = [
    [payload.title],
    [payload.subtitle],
    [],
    payload.columns,
    ...payload.rows,
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Report');
  XLSX.writeFile(wb, `${payload.fileName}.xlsx`);
}

export function exportToPDF(payload: ReportExportPayload): void {
  const doc = new jsPDF({ orientation: payload.columns.length > 6 ? 'landscape' : 'portrait' });
  doc.setFontSize(14);
  doc.text(payload.title, 14, 16);
  doc.setFontSize(9);
  doc.setTextColor(100);
  doc.text(payload.subtitle, 14, 22);

  autoTable(doc, {
    startY: 28,
    head: [payload.columns],
    body: payload.rows.map((r) => r.map((c) => String(c ?? ''))),
    styles: { fontSize: 8, cellPadding: 2.5 },
    headStyles: { fillColor: [15, 23, 42], textColor: 255 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  doc.save(`${payload.fileName}.pdf`);
}
