import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { STATUSES, type PolicyStatus } from "../../domain/book";
import { FIELD_LABELS, IMPORT_FIELDS, parseCsv, type ImportField } from "../../domain/csv";
import { readXlsx } from "../../domain/xlsx";
import { Notice } from "../components/Shell";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { ApiError, api } from "../lib/api";

type Preview = {
  headers: string[];
  rowCount: number;
  mapping: Partial<Record<ImportField, string | null>>;
  sample: string[][];
  statuses: string[];
  preset: { name: string; source: "builtin" | "saved" } | null;
  needsMapping: boolean;
  note: string;
  errors: { row: number; message: string }[];
  counts: { byStatus: Record<string, number>; created: number; updated: number; unchanged: number; changes: string[] } | null;
};

type Table = { headers: string[]; rows: string[][] };

export function ImportPage() {
  const [params] = useSearchParams();
  const carrierId = params.get("carrier") ?? "";
  const [carrierName, setCarrierName] = useState("");
  const [table, setTable] = useState<Table | null>(null);
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [mapping, setMapping] = useState<Partial<Record<ImportField, string | null>>>({});
  const [statusMap, setStatusMap] = useState<Record<string, PolicyStatus>>({});
  const [presetName, setPresetName] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ created: number; updated: number; unchanged: number; errors: { row: number; message: string }[]; changes: string[] } | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!carrierId) return;
    api<{ carriers: { id: string; name: string }[] }>("/api/carriers")
      .then((payload) => setCarrierName(payload.carriers.find((carrier) => carrier.id === carrierId)?.name ?? ""))
      .catch(() => setCarrierName(""));
  }, [carrierId]);

  async function previewTable(nextTable: Table, name: string, explicit = false) {
    setFileName(name);
    setTable(nextTable);
    setResult(null);
    setPending(true);
    setError("");
    if (!explicit) setStatusMap({});
    try {
      const next = await api<Preview>("/api/import/preview", {
        method: "POST",
        body: JSON.stringify({
          headers: nextTable.headers,
          rows: nextTable.rows,
          carrierId,
          carrierName,
          ...(explicit ? { mapping, statusMap } : {}),
        }),
      });
      setPreview(next);
      setMapping(next.mapping);
      if (next.preset?.source === "saved") setPresetName(next.preset.name);
      const initial: Record<string, PolicyStatus> = explicit ? { ...statusMap } : {};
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

  async function onFile(file: File) {
    if (file.name.toLowerCase().endsWith(".xls") && !file.name.toLowerCase().endsWith(".xlsx")) {
      setError("Save the report as .xlsx or .csv.");
      return;
    }
    const parsed = file.name.toLowerCase().endsWith(".xlsx") ? await readXlsx(await file.arrayBuffer()) : parseCsv(await file.text());
    await previewTable(parsed, file.name);
  }

  async function loadSample(path: string, name: string) {
    const text = await fetch(path).then((response) => response.text());
    await previewTable(parseCsv(text), name);
  }

  async function commit() {
    if (!preview) return;
    setPending(true);
    setError("");
    try {
      if (!table) return;
      const body = { headers: table.headers, rows: table.rows };
      const next = await api<{ created: number; updated: number; unchanged: number; errors: { row: number; message: string }[]; changes: string[] }>(
        "/api/import/commit",
        { method: "POST", body: JSON.stringify({ ...body, mapping, statusMap, carrierId, carrierName, presetName }) },
      );
      setResult(next);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Import failed.");
    } finally {
      setPending(false);
    }
  }

  const unknown = (preview?.statuses ?? []).filter((status) => !STATUSES.some((item) => item.toLowerCase() === status.toLowerCase()));
  const showWizard = Boolean(preview && preview.preset?.source !== "builtin");

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-4xl">Import a carrier report</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          CSV and Excel files are both accepted. An Aetna policySummary export is recognized from its header row. Any other report can be mapped once and saved as a preset for that carrier.
          {carrierName ? ` This import is for ${carrierName}.` : ""}
        </p>
      </header>
      {error ? <Notice>{error}</Notice> : null}
      <div className="rounded-2xl border border-line bg-card p-5">
        <label className="block text-sm font-medium">CSV or Excel file</label>
        <input
          className="mt-3 block w-full text-sm"
          type="file"
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void onFile(file).catch((caught) => setError(caught instanceof Error ? caught.message : "Could not read that file."));
          }}
        />
        <div className="mt-3 flex flex-wrap gap-3 text-sm">
          <button type="button" className="text-teal-dark" onClick={() => void loadSample("/aetna-sample.csv", "aetna-sample.csv")}>Load fictional Aetna sample</button>
          <button type="button" className="text-teal-dark" onClick={() => void loadSample("/custom-report.csv", "custom-report.csv")}>Load a report that needs mapping</button>
          <a className="text-teal-dark" href="/demo-book.csv">Download the book sample</a>
        </div>
        {fileName ? <p className="mt-2 text-xs text-muted">{fileName}</p> : null}
      </div>
      {pending && !preview ? <p className="text-sm text-muted">Reading columns...</p> : null}
      {preview ? (
        <section className="space-y-4 rounded-2xl border border-line bg-card p-5">
          <h2 className="font-display text-2xl">{preview.preset ? `${preview.preset.name} preset detected` : "Map columns"}</h2>
          <p className="text-sm text-muted">{preview.rowCount} data rows. Required: client name, carrier, policy #, and status.</p>
          {preview.note ? <p className="text-sm">{preview.note}</p> : null}
          {preview.counts ? (
            <div className="grid gap-2 sm:grid-cols-4">
              <Count label="New" value={preview.counts.created} />
              <Count label="Updated" value={preview.counts.updated} />
              <Count label="Unchanged" value={preview.counts.unchanged} />
              <Count label="Statuses" value={Object.entries(preview.counts.byStatus).map(([status, count]) => `${status} ${count}`).join(", ") || "None"} />
            </div>
          ) : null}
          {preview.counts?.changes.length ? (
            <ul className="text-sm">
              {preview.counts.changes.slice(0, 8).map((change) => <li key={change}>{change}</li>)}
            </ul>
          ) : null}
          {showWizard ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {IMPORT_FIELDS.map((field) => (
                <label key={field} className="grid gap-1 text-sm">
                  <span className="font-medium">{FIELD_LABELS[field]}</span>
                  <select
                    aria-label={FIELD_LABELS[field]}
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
          ) : null}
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
          {showWizard ? (
            <label className="grid max-w-sm gap-1 text-sm">
              <span className="font-medium">Save this mapping as</span>
              <Input aria-label="Preset name" placeholder="TruStage" value={presetName} onChange={(event) => setPresetName(event.target.value)} />
            </label>
          ) : null}
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-xs">
              <thead>
                <tr>
                  {preview.headers.slice(0, 8).map((header) => (
                    <th key={header} className="whitespace-nowrap px-2 py-2 text-muted">{header}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.sample.map((row, index) => (
                  <tr key={index} className="border-t border-line">
                    {preview.headers.slice(0, 8).map((_, cell) => (
                      <td key={cell} className="whitespace-nowrap px-2 py-2">{row[cell]}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap gap-2">
            {showWizard && table ? (
              <Button type="button" variant="outline" disabled={pending} onClick={() => void previewTable(table, fileName, true)}>Update preview</Button>
            ) : null}
            <Button onClick={() => void commit()} disabled={pending || preview.needsMapping}>
              {pending ? "Importing..." : "Import into my book"}
            </Button>
          </div>
        </section>
      ) : null}
      {result ? (
        <Notice tone="ok">
          Created {result.created}, updated {result.updated}, unchanged {result.unchanged}.
          {result.errors.length > 0 ? ` ${result.errors.length} rows were skipped.` : " No rows were skipped."}
          {result.changes.slice(0, 5).map((change) => <span key={change} className="mt-1 block">{change}</span>)}
        </Notice>
      ) : null}
    </div>
  );
}

function Count({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl bg-paper px-3 py-2">
      <p className="text-xs uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-1 text-sm font-medium">{value}</p>
    </div>
  );
}

