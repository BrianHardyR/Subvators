// Hands the viewer a file to save (a CSV, a backup), from a Blob or text made in the page.
export function saveFile(data: Blob | string, name: string, type = "text/csv;charset=utf-8"): void {
  const url = URL.createObjectURL(typeof data === "string" ? new Blob([data], { type }) : data);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
