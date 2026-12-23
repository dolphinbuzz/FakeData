const MAX_BATCH_SIZE = 100;

export function parseBatchSize(value) {
  const text = String(value).trim();
  if (!/^\d+$/.test(text)) {
    throw new RangeError("Informe uma quantidade inteira entre 1 e 100.");
  }
  const count = Number(text);
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_BATCH_SIZE) {
    throw new RangeError("Informe uma quantidade inteira entre 1 e 100.");
  }
  return count;
}

function assertRecords(records) {
  if (!Array.isArray(records) || records.length === 0) {
    throw new TypeError("Não há registros para exportar.");
  }
}

export function quoteCsvCell(value) {
  const text = String(value);
  const safeText = /^[\t\r\n ]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safeText.replace(/"/g, '""')}"`;
}

export function serializeRecordsAsJson(records) {
  assertRecords(records);
  return JSON.stringify(records, null, 2);
}

export function serializeRecordsAsCsv(records) {
  assertRecords(records);
  const headers = Object.keys(records[0]);
  const rows = records.map((record) => headers.map((header) => {
    const value = record[header] == null ? "" : String(record[header]);
    return value;
  }));
  return `\uFEFF${[headers, ...rows].map((row) => row.map(quoteCsvCell).join(",")).join("\r\n")}`;
}

function normalizeTableName(table) {
  const texto = String(table || "fakedata").trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(texto)) {
    throw new RangeError("Informe um nome de tabela SQL válido.");
  }
  return texto;
}

function quoteSqlValue(value) {
  if (value == null) return "NULL";
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  return `'${String(value).replace(/'/g, "''")}'`;
}

function quoteSqlIdentifier(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

export function serializeRecordsAsSql(records, { table = "fakedata" } = {}) {
  assertRecords(records);
  const nomeTabela = normalizeTableName(table);
  const headers = Object.keys(records[0]);
  const colunas = headers.map(quoteSqlIdentifier).join(", ");
  return records
    .map((record) => {
      const valores = headers.map((header) => quoteSqlValue(record[header])).join(", ");
      return `INSERT INTO ${nomeTabela} (${colunas}) VALUES (${valores});`;
    })
    .join("\n");
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function serializeRecordsAsXml(records) {
  assertRecords(records);
  const linhas = records.map((record) => {
    const campos = Object.entries(record).map(([key, value]) =>
      `    <campo nome="${escapeXml(key)}">${value == null ? "" : escapeXml(value)}</campo>`
    );
    return `  <registro>\n${campos.join("\n")}\n  </registro>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<registros>\n${linhas.join("\n")}\n</registros>`;
}
