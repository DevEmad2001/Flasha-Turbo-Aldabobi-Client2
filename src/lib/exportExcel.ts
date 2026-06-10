export type ExcelCell = string | number | boolean | Date | null | undefined;

export type ExcelSheet = {
  name: string;
  rows: ExcelCell[][] | Record<string, ExcelCell>[];
  columnWidth?: number;
};

export async function exportExcelFile(sheets: ExcelSheet[], filename: string) {
  const { Workbook } = await import("exceljs");
  const workbook = new Workbook();

  for (const sheet of sheets) {
    const worksheet = workbook.addWorksheet(sheet.name.slice(0, 31));
    const firstRow = sheet.rows[0];

    if (firstRow && !Array.isArray(firstRow)) {
      const headers = Object.keys(firstRow);
      worksheet.addRow(headers);
      worksheet.addRows(
        (sheet.rows as Record<string, ExcelCell>[]).map((row) =>
          headers.map((header) => row[header])
        )
      );
    } else {
      worksheet.addRows(sheet.rows as ExcelCell[][]);
    }

    worksheet.columns.forEach((column) => {
      column.width = sheet.columnWidth ?? 22;
    });
    worksheet.getRow(1).font = { bold: true };
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
