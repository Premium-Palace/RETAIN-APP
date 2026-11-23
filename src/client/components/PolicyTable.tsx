import { Link } from "react-router";
import { formatDate, formatMoney } from "../../domain/values";
import type { Policy } from "../types";
import { Badge } from "./ui/badge";

const columns = [
  ["client_name", "Client name"],
  ["phone", "Phone"],
  ["carrier", "Carrier"],
  ["policy_number", "Policy #"],
  ["product", "Product"],
  ["face_amount", "Face amount"],
  ["monthly_premium", "Monthly premium"],
  ["draft_day", "Draft day"],
  ["effective_date", "Effective date"],
  ["writing_agent", "Writing agent"],
  ["status", "Status"],
  ["notes", "Notes"],
  ["lapse_reason", "Lapse reason"],
  ["date_flagged", "Date flagged"],
  ["paid_to_date", "Paid-to date"],
  ["grace_end", "Grace end"],
] as const;

export function PolicyTable({
  policies,
  sort,
  dir,
  onSort,
  onEdit,
}: {
  policies: Policy[];
  sort: string;
  dir: string;
  onSort: (column: string) => void;
  onEdit: (policy: Policy) => void;
}) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-line bg-card">
      <table className="min-w-[1400px] w-full border-collapse text-left text-sm">
        <thead className="bg-paper text-xs uppercase tracking-wide text-muted">
          <tr>
            {columns.map(([key, label]) => (
              <th key={key} className="sticky top-0 whitespace-nowrap px-3 py-3 font-medium">
                <button type="button" className="hover:text-ink" onClick={() => onSort(key)}>
                  {label}
                  {sort === key ? (dir === "asc" ? " ↑" : " ↓") : ""}
                </button>
              </th>
            ))}
            <th className="px-3 py-3" />
          </tr>
        </thead>
        <tbody>
          {policies.map((policy) => (
            <tr key={policy.id} className="border-t border-line align-top">
              <td className="whitespace-nowrap px-3 py-3 font-medium">{policy.clientName}</td>
              <td className="whitespace-nowrap px-3 py-3">{policy.phone}</td>
              <td className="whitespace-nowrap px-3 py-3">{policy.carrier}</td>
              <td className="whitespace-nowrap px-3 py-3">{policy.policyNumber}</td>
              <td className="whitespace-nowrap px-3 py-3">{policy.product}</td>
              <td className="whitespace-nowrap px-3 py-3">{formatMoney(policy.faceAmount)}</td>
              <td className="whitespace-nowrap px-3 py-3">{formatMoney(policy.monthlyPremium)}</td>
              <td className="px-3 py-3">{policy.draftDay ?? ""}</td>
              <td className="whitespace-nowrap px-3 py-3">{formatDate(policy.effectiveDate)}</td>
              <td className="whitespace-nowrap px-3 py-3">{policy.writingAgent}</td>
              <td className="whitespace-nowrap px-3 py-3">
                <Badge tone={policy.status}>{policy.status}</Badge>
                {policy.potentialLapse ? <span className="ml-2 text-xs text-copper">Potential lapse</span> : null}
                {policy.pastDueFlag === "Slightly past due" && !policy.potentialLapse ? <span className="ml-2 text-xs text-copper">Slightly past due</span> : null}
              </td>
              <td className="max-w-xs px-3 py-3 text-muted">{policy.notes}</td>
              <td className="max-w-xs px-3 py-3">{policy.lapseReason}</td>
              <td className="whitespace-nowrap px-3 py-3">{formatDate(policy.dateFlagged)}</td>
              <td className="whitespace-nowrap px-3 py-3">{formatDate(policy.paidToDate)}</td>
              <td className="whitespace-nowrap px-3 py-3">{formatDate(policy.graceEnd)}</td>
              <td className="whitespace-nowrap px-3 py-3">
                <Link className="text-sm font-medium text-teal-dark hover:underline" to={`/documents?policy=${policy.id}`}>Documents</Link>
                <button type="button" className="ml-3 text-sm font-medium text-teal-dark hover:underline" onClick={() => onEdit(policy)}>
                  Edit
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
