type Cell = string | number | null;
function safeCell(value: Cell) {
  if (typeof value === "string" && /^[\s\uFEFF]*[=+@\-]/.test(value))
    return "'" + value;
  return String(value ?? "");
}
export function ledgerCsv(filename: string, lines: Cell[][]) {
  const body = lines
    .map((line) =>
      line.map((v) => '"' + safeCell(v).replaceAll('"', '""') + '"').join(","),
    )
    .join("\r\n");
  const url = URL.createObjectURL(
    new Blob(["\uFEFF", body], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
