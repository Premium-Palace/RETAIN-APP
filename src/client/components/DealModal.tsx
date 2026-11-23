import { useEffect, useState } from "react";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { ApiError, api } from "../lib/api";

type Catalog = { carriers: { carrier: string; products: string[] }[] };

export function DealModal({ open, onOpenChange, onSaved }: { open: boolean; onOpenChange: (open: boolean) => void; onSaved: () => void }) {
  const today = new Date().toISOString().slice(0, 10);
  const [catalog, setCatalog] = useState<Catalog>({ carriers: [] });
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [form, setForm] = useState({
    clientName: "",
    phone: "",
    annualPremium: "",
    policyNumber: "",
    carrier: "",
    product: "",
    soldDate: today,
    effectiveDate: today,
    needsCancel: "no",
    pipeline: "Underwriting",
  });

  useEffect(() => {
    if (!open) return;
    api<Catalog>("/api/catalog").then(setCatalog).catch(() => setCatalog({ carriers: [] }));
  }, [open]);

  const products = catalog.carriers.find((item) => item.carrier === form.carrier)?.products ?? [];

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      await api("/api/deals", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          annualPremium: Number(form.annualPremium),
          needsCancel: form.needsCancel === "yes",
        }),
      });
      onSaved();
      onOpenChange(false);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not save the deal.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>New Sale</DialogTitle>
        <p className="mt-1 text-sm text-muted">Add a deal to your pipeline.</p>
        <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={(event) => void submit(event)}>
          {error ? <p className="sm:col-span-2 text-sm text-danger">{error}</p> : null}
          <Field label="Client name"><Input required value={form.clientName} onChange={(event) => setForm({ ...form, clientName: event.target.value })} /></Field>
          <Field label="Client phone"><Input required value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></Field>
          <Field label="Annual premium ($)"><Input required inputMode="decimal" value={form.annualPremium} onChange={(event) => setForm({ ...form, annualPremium: event.target.value })} /></Field>
          <Field label="Policy number"><Input required value={form.policyNumber} onChange={(event) => setForm({ ...form, policyNumber: event.target.value })} /></Field>
          <Field label="Carrier">
            <Select value={form.carrier} onChange={(value) => setForm({ ...form, carrier: value, product: "" })}>
              <option value="">Choose a carrier</option>
              {catalog.carriers.map((item) => <option key={item.carrier}>{item.carrier}</option>)}
            </Select>
          </Field>
          <Field label="Product">
            <Select value={form.product} disabled={!form.carrier} onChange={(value) => setForm({ ...form, product: value })}>
              <option value="">{form.carrier ? "Choose a product" : "Pick a carrier first"}</option>
              {products.map((product) => <option key={product}>{product}</option>)}
            </Select>
          </Field>
          <Field label="Sold date"><Input required type="date" value={form.soldDate} onChange={(event) => setForm({ ...form, soldDate: event.target.value })} /></Field>
          <Field label="Effective date"><Input required type="date" value={form.effectiveDate} onChange={(event) => setForm({ ...form, effectiveDate: event.target.value })} /></Field>
          <Field label="Does the client need to cancel an existing policy?">
            <Select value={form.needsCancel} onChange={(value) => setForm({ ...form, needsCancel: value })}>
              <option value="no">No</option>
              <option value="yes">Yes</option>
            </Select>
          </Field>
          <Field label="Status">
            <Select value={form.pipeline} onChange={(value) => setForm({ ...form, pipeline: value })}>
              <option>Underwriting</option>
              <option>Approved</option>
            </Select>
          </Field>
          <div className="sm:col-span-2">
            <Button type="submit" disabled={pending}>{pending ? "Saving..." : "Submit deal"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function KpiModal({ open, onOpenChange, day, onSaved }: { open: boolean; onOpenChange: (open: boolean) => void; day?: string; onSaved: () => void }) {
  const today = day || new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({ day: today, dials: "0", answers: "0", presentations: "0", appointments: "0", leadSpend: "0", deposits: "0" });
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  useEffect(() => { if (open) setForm((current) => ({ ...current, day: day || current.day || today })); }, [open, day, today]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      await api("/api/kpis", {
        method: "POST",
        body: JSON.stringify({
          day: form.day,
          dials: Number(form.dials),
          answers: Number(form.answers),
          presentations: Number(form.presentations),
          appointments: Number(form.appointments),
          leadSpend: Number(form.leadSpend),
          deposits: Number(form.deposits),
        }),
      });
      onSaved();
      onOpenChange(false);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Could not save KPIs.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>Daily KPIs</DialogTitle>
        <p className="mt-1 text-sm text-muted">Log your activity for the day. Type 0 if none.</p>
        <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={(event) => void submit(event)}>
          {error ? <p className="sm:col-span-2 text-sm text-danger">{error}</p> : null}
          <Field label="Date"><Input required type="date" value={form.day} onChange={(event) => setForm({ ...form, day: event.target.value })} /></Field>
          <Field label="Outbound dials"><Input inputMode="numeric" value={form.dials} onChange={(event) => setForm({ ...form, dials: event.target.value })} /></Field>
          <Field label="Answers / billable calls"><Input inputMode="numeric" value={form.answers} onChange={(event) => setForm({ ...form, answers: event.target.value })} /></Field>
          <Field label="Full presentations"><Input inputMode="numeric" value={form.presentations} onChange={(event) => setForm({ ...form, presentations: event.target.value })} /></Field>
          <Field label="Appointments booked"><Input inputMode="numeric" value={form.appointments} onChange={(event) => setForm({ ...form, appointments: event.target.value })} /></Field>
          <Field label="Lead spend"><Input inputMode="decimal" value={form.leadSpend} onChange={(event) => setForm({ ...form, leadSpend: event.target.value })} /></Field>
          <Field label="Deposits"><Input inputMode="decimal" value={form.deposits} onChange={(event) => setForm({ ...form, deposits: event.target.value })} /></Field>
          <div className="sm:col-span-2"><Button type="submit" disabled={pending}>{pending ? "Saving..." : "Save KPIs"}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="grid gap-1 text-sm"><span className="font-medium">{label}</span>{children}</label>;
}

function Select({ value, onChange, disabled, children }: { value: string; onChange: (value: string) => void; disabled?: boolean; children: React.ReactNode }) {
  return <select className="h-10 rounded-lg border border-line bg-card px-3 disabled:opacity-50" value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>{children}</select>;
}
