import { useState } from "react";
import { FIELD_LABELS, IMPORT_FIELDS, type ImportField } from "../../domain/csv";
import { STATUSES, type PolicyStatus } from "../../domain/book";
import { Notice } from "../components/Shell";
import { Button } from "../components/ui/button";
import { ApiError, api } from "../lib/api";

type Preview = {
  headers: string[];
  rowCount: number;
  mapping: Partial<Record<ImportField, string | null>>;
  sample: string[][];
  statuses: string[];
};

export function ImportPage() {
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [mapping, setMapping] = useState<Partial<Record<ImportField, string | null>>>({});
  const [statusMap, setStatusMap] = useState<Record<string, PolicyStatus>>({});
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ created: number; updated: number; errors: { row: number; message: string }[] } | null>(null);
  const [pending, setPending] = useState(false);

  async function onFile(file: File) {
    const text = await file.text();
    setFileName(file.name);
    setCsv(text);
    setResult(null);
    setPending(true);
    setError("");
    try {
      const next = await api<Preview>("/api/import/preview", { method: "POST", body: JSON.stringify({ csv: text }) });
      setPreview(next);
      setMapping(next.mapping);
      const initial: Record<string, PolicyStatus> = {};
      for (const status of next.statuses) {
        const known = STATUSES.find((item) => item.toLowerCase() === status.toLowerCase());
        if (known) initial[status] = known;
      }
      setStatusMap(initial);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not read that file.");
    } finally {
      setPending(false);
    }
  }

  async function commit() {
    setPending(true);
    setError("");
    try {
      const next = await api<{ created: number; updated: number; errors: { row: number; message: string }[] }>(
        "/api/import/commit",
        { method: "POST", body: JSON.stringify({ csv, mapping, statusMap }) },
      );
      setResult(next);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Import failed.");
    } finally {
      setPending(false);
    }
  }

  const unknown = (preview?.statuses ?? []).filter((status) => !STATUSES.some((item) => item.toLowerCase() === status.toLowerCase()));

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-4xl">Import a carrier report</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          Map the file's columns onto your book. Rows match an existing policy when the carrier, policy #, and writing agent are the same. A sample of fictional rows is available if you want to practice.
        </p>
      </header>
      {error ? <Notice>{error}</Notice> : null}
      <div className="rounded-2xl border border-line bg-card p-5">
        <label className="block text-sm font-medium">CSV file</label>
        <input
          className="mt-3 block w-full text-sm"
          type="file"
          accept=".csv,text/csv"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void onFile(file);
          }}
        />
        <a className="mt-3 inline-block text-sm text-teal-dark" href="/demo-book.csv">
          Download the fictional sample
        </a>
        {fileName ? <p className="mt-2 text-xs text-muted">{fileName}</p> : null}
      </div>
      {pending && !preview ? <p className="text-sm text-muted">Reading columns...</p> : null}
      {preview ? (
        <section className="space-y-4 rounded-2xl border border-line bg-card p-5">
          <h2 className="font-display text-2xl">Map columns</h2>
          <p className="text-sm text-muted">{preview.rowCount} data rows. Required: client name, carrier, policy #, and status.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {IMPORT_FIELDS.map((field) => (
              <label key={field} className="grid gap-1 text-sm">
                <span className="font-medium">{FIELD_LABELS[field]}</span>
                <select
                  className="h-10 rounded-lg border border-line bg-card px-3"
                  value={mapping[field] ?? ""}
                  onChange={(event) => setMapping({ ...mapping, [field]: event.target.value || null })}
                >
                  <option value="">Skip</option>
                  {preview.headers.map((header) => (
                    <option key={header}>{header}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          {unknown.length > 0 ? (
            <div className="space-y-3">
              <h3 className="font-medium">Map unrecognized statuses</h3>
              {unknown.map((status) => (
                <label key={status} className="grid gap-1 text-sm sm:grid-cols-[180px_1fr] sm:items-center">
                  <span>{status}</span>
                  <select
                    className="h-10 rounded-lg border border-line bg-card px-3"
                    value={statusMap[status] ?? ""}
                    onChange={(event) => setStatusMap({ ...statusMap, [status]: event.target.value as PolicyStatus })}
                  >
                    <option value="">Choose a status</option>
                    {STATUSES.map((item) => (
                      <option key={item}>{item}</option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          ) : null}
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-xs">
              <thead>
                <tr>
                  {preview.headers.map((header) => (
                    <th key={header} className="whitespace-nowrap px-2 py-2 text-muted">
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.sample.map((row, index) => (
                  <tr key={index} className="border-t border-line">
                    {preview.headers.map((_, cell) => (
                      <td key={cell} className="whitespace-nowrap px-2 py-2">
                        {row[cell]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Button onClick={() => void commit()} disabled={pending}>
            {pending ? "Importing..." : "Import into my book"}
          </Button>
        </section>
      ) : null}
      {result ? (
        <Notice tone="ok">
          Created {result.created}, updated {result.updated}.
          {result.errors.length > 0 ? ` ${result.errors.length} rows were skipped.` : " No rows were skipped."}
          {result.errors.slice(0, 5).map((item) => (
            <span key={item.row} className="mt-1 block">
              Row {item.row}: {item.message}
            </span>
          ))}
        </Notice>
      ) : null}
    </div>
  );
}
