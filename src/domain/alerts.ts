import { daysBetween } from "./values";

export type AlertCandidate = {
  id: string;
  status: string;
  paidToDate: string | null;
  graceEnd: string | null;
  potentialLapse: boolean;
};

export type AlertDecision = {
  flag: boolean;
  newlyFlagged: boolean;
  clear: boolean;
  reason: string | null;
};

export function evaluateAlert(
  policy: AlertCandidate,
  today: string,
  graceWarningDays: number,
): AlertDecision {
  if (policy.status !== "Active") {
    return { flag: false, newlyFlagged: false, clear: policy.potentialLapse, reason: null };
  }
  let reason: string | null = null;
  if (policy.paidToDate && policy.paidToDate < today) {
    reason = "Paid-to date is past due";
  } else if (policy.graceEnd) {
    const days = daysBetween(today, policy.graceEnd);
    if (days < 0) reason = "Grace period has ended";
    else if (days <= graceWarningDays) {
      reason = days === 0 ? "Grace period ends today" : `Grace period ends in ${days} day${days === 1 ? "" : "s"}`;
    }
  }
  if (!reason) {
    return { flag: false, newlyFlagged: false, clear: policy.potentialLapse, reason: null };
  }
  return {
    flag: true,
    newlyFlagged: !policy.potentialLapse,
    clear: false,
    reason,
  };
}
