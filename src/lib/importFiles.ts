import * as XLSX from 'xlsx';

export class ImportPasswordError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImportPasswordError';
  }
}

export async function readImportFile(file: File, password?: string): Promise<{ rows: unknown[][]; text: string }> {
  const extension = file.name.split('.').pop()?.toLowerCase();
  const buffer = await file.arrayBuffer();
  if (extension === 'pdf') {
    const [pdfjs, workerAsset] = await Promise.all([
      import('pdfjs-dist'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ]);
    pdfjs.GlobalWorkerOptions.workerSrc = workerAsset.default;
    let document;
    try {
      document = await pdfjs.getDocument({ data: new Uint8Array(buffer), password }).promise;
    } catch (error) {
      if (error instanceof Error && error.name === 'PasswordException') {
        throw new ImportPasswordError(password ? 'That password did not unlock the PDF. Try again.' : 'This PDF requires a password.');
      }
      throw error;
    }
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const lines: { y: number; x: number; text: string }[] = [];
      content.items.forEach((item) => {
        if (!('str' in item) || !('transform' in item) || !item.str.trim()) return;
        lines.push({ y: Math.round(item.transform[5] / 3) * 3, x: item.transform[4], text: item.str.trim() });
      });
      const grouped = new Map<number, { x: number; text: string }[]>();
      lines.forEach(({ y, x, text }) => grouped.set(y, [...(grouped.get(y) ?? []), { x, text }]));
      pages.push([...grouped.entries()]
        .sort(([firstY], [secondY]) => secondY - firstY)
        .map(([, items]) => items.sort((first, second) => first.x - second.x).map(({ text }) => text).join(' | '))
        .join('\n'));
    }
    const text = pages.join('\n');
    return { rows: parseDelimitedRows(text, '|'), text };
  }
  if (extension === 'csv' || extension === 'txt') {
    const text = new TextDecoder().decode(buffer).replace(/^\uFEFF/, '');
    return { rows: parseDelimitedRows(text), text };
  }
  if (extension !== 'xlsx' && extension !== 'xls') throw new Error('Choose a PDF, Excel, or CSV file.');
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, { type: 'array', cellDates: true, password });
  } catch (error) {
    if (error instanceof Error && /password|encrypt/i.test(error.message)) {
      throw new ImportPasswordError(password ? 'That password could not unlock the Excel file. Try again.' : 'This Excel file requires a password.');
    }
    throw error;
  }
  const sheetName = workbook.SheetNames[0];
  const sheet = sheetName ? workbook.Sheets[sheetName] : undefined;
  if (!sheet) throw new Error('The workbook contains no sheets.');
  return {
    rows: XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: true, blankrows: false }),
    text: XLSX.utils.sheet_to_csv(sheet),
  };
}

function parseDelimitedRows(text: string, preferredDelimiter?: string): string[][] {
  const lines = text.replace(/\r/g, '').split('\n').filter((line) => line.trim());
  return lines.map((line) => {
    const delimiter = preferredDelimiter || detectDelimiter(line);
    const values: string[] = [];
    let value = '';
    let quoted = false;
    for (let index = 0; index < line.length; index += 1) {
      const character = line[index];
      if (character === '"') {
        if (quoted && line[index + 1] === '"') { value += '"'; index += 1; }
        else quoted = !quoted;
      } else if (character === delimiter && !quoted) {
        values.push(value.trim());
        value = '';
      } else value += character;
    }
    values.push(value.trim());
    return values;
  });
}

function detectDelimiter(line: string) {
  return ['\t', '|', ',', ';'].reduce((selected, delimiter) => line.split(delimiter).length > line.split(selected).length ? delimiter : selected, ',');
}
