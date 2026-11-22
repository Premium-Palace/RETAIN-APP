import { useState } from "react";
import { STATUSES } from "../../domain/book";
import type { Policy } from "../types";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Textarea } from "./ui/textarea";

export type PolicyDraft = {
  clientName: string;
  phone: string;
  carrier: string;
  policyNumber: string;
  product: string;
  faceAmount: string;
  monthlyPremium: string;
  draftDay: string;
  effectiveDate: string;
  writingAgent: string;
  status: string;
  notes: string;
  lapseReason: string;
  dateFlagged: string;
  paidToDate: string;
  graceEnd: string;
  potentialLapse: boolean;
  smsConsent: boolean;
};

export function emptyDraft(writingAgent = ""): PolicyDraft {
  return {
    clientName: "",
    phone: "",
    carrier: "",
    policyNumber: "",
    product: "",
    faceAmount: "",
    monthlyPremium: "",
    draftDay: "",
    effectiveDate: "",
    writingAgent,
    status: "Active",
    notes: "",
    lapseReason: "",
    dateFlagged: "",
    paidToDate: "",
    graceEnd: "",
    potentialLapse: false,
    smsConsent: false,
  };
}

export function draftFromPolicy(policy: Policy): PolicyDraft {
  return {
    clientName: policy.clientName,
    phone: policy.phone,
    carrier: policy.carrier,
    policyNumber: policy.policyNumber,
    product: policy.product,
    faceAmount: policy.faceAmount?.toString() ?? "",
    monthlyPremium: policy.monthlyPremium?.toString() ?? "",
    draftDay: policy.draftDay?.toString() ?? "",
    effectiveDate: policy.effectiveDate ?? "",
    writingAgent: policy.writingAgent,
    status: policy.status,
    notes: policy.notes,
    lapseReason: policy.lapseReason,
    dateFlagged: policy.dateFlagged ?? "",
    paidToDate: policy.paidToDate ?? "",
    graceEnd: policy.graceEnd ?? "",
    potentialLapse: policy.potentialLapse,
    smsConsent: policy.smsConsent,
  };
}

export function draftPayload(draft: PolicyDraft) {
  return {
    ...draft,
    faceAmount: draft.faceAmount,
    monthlyPremium: draft.monthlyPremium,
    draftDay: draft.draftDay,
    potentialLapse: draft.status === "Active" && draft.potentialLapse,
    smsConsent: draft.smsConsent,
  };
}

export function PolicyForm({
  initial,
  optedOut,
  pending,
  onSubmit,
}: {
  initial: PolicyDraft;
  optedOut?: boolean;
  pending: boolean;
  onSubmit: (draft: PolicyDraft) => Promise<void>;
}) {
  const [draft, setDraft] = useState(initial);
  function set<K extends keyof PolicyDraft>(key: K, value: PolicyDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void onSubmit(draft);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="clientName" label="Client name">
          <Input id="clientName" value={draft.clientName} onChange={(event) => set("clientName", event.target.value)} required />
        </Field>
        <Field id="phone" label="Phone">
          <Input id="phone" value={draft.phone} onChange={(event) => set("phone", event.target.value)} />
        </Field>
        <Field id="carrier" label="Carrier">
          <Input id="carrier" value={draft.carrier} onChange={(event) => set("carrier", event.target.value)} required />
        </Field>
        <Field id="policyNumber" label="Policy #">
          <Input id="policyNumber" value={draft.policyNumber} onChange={(event) => set("policyNumber", event.target.value)} required />
        </Field>
        <Field id="product" label="Product">
          <Input id="product" value={draft.product} onChange={(event) => set("product", event.target.value)} />
        </Field>
        <Field id="status" label="Status">
          <select id="status" className="h-10 w-full rounded-lg border border-line bg-card px-3 text-sm" value={draft.status} onChange={(event) => set("status", event.target.value)}>
            {STATUSES.map((status) => (
              <option key={status}>{status}</option>
            ))}
          </select>
        </Field>
        <Field id="faceAmount" label="Face amount">
          <Input id="faceAmount" inputMode="decimal" value={draft.faceAmount} onChange={(event) => set("faceAmount", event.target.value)} />
        </Field>
        <Field id="monthlyPremium" label="Monthly premium">
          <Input id="monthlyPremium" inputMode="decimal" value={draft.monthlyPremium} onChange={(event) => set("monthlyPremium", event.target.value)} />
        </Field>
        <Field id="draftDay" label="Draft day">
          <Input id="draftDay" inputMode="numeric" value={draft.draftDay} onChange={(event) => set("draftDay", event.target.value)} />
        </Field>
        <Field id="effectiveDate" label="Effective date">
          <Input id="effectiveDate" type="date" value={draft.effectiveDate} onChange={(event) => set("effectiveDate", event.target.value)} />
        </Field>
        <Field id="writingAgent" label="Writing agent">
          <Input id="writingAgent" value={draft.writingAgent} onChange={(event) => set("writingAgent", event.target.value)} />
        </Field>
        <Field id="paidToDate" label="Paid-to date">
          <Input id="paidToDate" type="date" value={draft.paidToDate} onChange={(event) => set("paidToDate", event.target.value)} />
        </Field>
        <Field id="graceEnd" label="Grace end">
          <Input id="graceEnd" type="date" value={draft.graceEnd} onChange={(event) => set("graceEnd", event.target.value)} />
        </Field>
        <Field id="dateFlagged" label="Date flagged">
          <Input id="dateFlagged" type="date" value={draft.dateFlagged} onChange={(event) => set("dateFlagged", event.target.value)} />
        </Field>
        <Field id="lapseReason" label="Lapse reason">
          <Input id="lapseReason" value={draft.lapseReason} onChange={(event) => set("lapseReason", event.target.value)} />
        </Field>
      </div>
      <Field id="notes" label="Notes">
        <Textarea id="notes" value={draft.notes} onChange={(event) => set("notes", event.target.value)} />
      </Field>
      {draft.status === "Active" ? (
        <CheckRow
          checked={draft.potentialLapse}
          onCheckedChange={(checked) => set("potentialLapse", checked)}
          label="Flag as a potential lapse"
          detail="Active policies with this flag show on the At Risk tab."
        />
      ) : null}
      <CheckRow
        checked={draft.smsConsent}
        disabled={optedOut}
        onCheckedChange={(checked) => set("smsConsent", checked)}
        label="Client agreed to texts about this policy"
        detail={
          optedOut
            ? "This client texted STOP. Sending stays blocked until they text START."
            : "Retain stores the time you record consent. Nothing sends without it."
        }
      />
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving..." : "Save policy"}
        </Button>
      </div>
    </form>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

function CheckRow({
  checked,
  onCheckedChange,
  label,
  detail,
  disabled,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  detail: string;
  disabled?: boolean;
}) {
  return (
    <label className="flex items-start gap-3 rounded-xl border border-line bg-paper px-3 py-3">
      <Checkbox className="mt-0.5" checked={checked} disabled={disabled} onCheckedChange={(value) => onCheckedChange(value === true)} />
      <span>
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-muted">{detail}</span>
      </span>
    </label>
  );
}
