// A small, dependency-free RFC 4180 style CSV reader used by the course
// catalogue import (requirement 128).
//
// It deliberately has no database or validation concerns so it can be unit
// tested on its own. Handles quoted fields, escaped quotes ("") inside quoted
// fields, embedded newlines, CRLF or LF line endings and a UTF-8 BOM.

const parseCsv = (input) => {
  const source = String(input ?? "").replace(/^\uFEFF/, "");

  if (source.trim() === "") {
    return { headers: [], rows: [], errors: [{ message: "The file is empty." }] };
  }

  const records = [];
  let record = [];
  let field = "";
  let inQuotes = false;
  let index = 0;
  // Tracks the real source line of each record so that blank lines do not make
  // the reported row numbers drift away from what the admin sees in a
  // spreadsheet.
  let lineNumber = 1;
  let recordStartLine = 1;

  while (index < source.length) {
    const char = source[index];

    if (inQuotes) {
      if (char === '"') {
        // A doubled quote inside a quoted field is a literal quote.
        if (source[index + 1] === '"') {
          field += '"';
          index += 2;
          continue;
        }
        inQuotes = false;
        index += 1;
        continue;
      }
      field += char;
      index += 1;
      continue;
    }

    if (char === '"') {
      inQuotes = true;
      index += 1;
      continue;
    }

    if (char === ",") {
      record.push(field);
      field = "";
      index += 1;
      continue;
    }

    // CR is dropped so that CRLF and LF behave identically.
    if (char === "\r") {
      index += 1;
      continue;
    }

    if (char === "\n") {
      record.push(field);
      records.push({ cells: record, lineNumber: recordStartLine });
      record = [];
      field = "";
      lineNumber += 1;
      recordStartLine = lineNumber;
      index += 1;
      continue;
    }

    field += char;
    index += 1;
  }

  // Flush the last record when the file has no trailing newline.
  if (field !== "" || record.length > 0) {
    record.push(field);
    records.push({ cells: record, lineNumber: recordStartLine });
  }

  // Drop blank lines, which are common at the end of hand-edited files.
  const populated = records.filter((entry) =>
    entry.cells.some((cell) => cell.trim() !== "")
  );

  if (populated.length === 0) {
    return { headers: [], rows: [], errors: [{ message: "The file is empty." }] };
  }

  if (populated.length === 1) {
    return {
      headers: populated[0].cells.map((cell) => cell.trim()),
      rows: [],
      errors: [
        {
          message:
            "The file only contains a header row. At least one course row is required.",
        },
      ],
    };
  }

  const headers = populated[0].cells.map((cell) => cell.trim());
  const duplicateHeaders = headers.filter(
    (header, position) => headers.indexOf(header) !== position
  );

  const errors = duplicateHeaders.length
    ? [
        {
          message: `The file has more than one column named "${duplicateHeaders[0]}".`,
        },
      ]
    : [];

  const rows = populated.slice(1).map((entry) => {
    const values = {};

    headers.forEach((header, columnIndex) => {
      values[header] = (entry.cells[columnIndex] ?? "").trim();
    });

    return {
      // The real line in the file, so the number matches the row the
      // administrator sees in a spreadsheet editor.
      lineNumber: entry.lineNumber,
      values,
    };
  });

  return { headers, rows, errors };
};

module.exports = {
  parseCsv,
};
