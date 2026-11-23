import { findCarrier, VERIFY_BEFORE_SENDING } from "./carriers";

export const SURRENDER_DISCLAIMER =
  "Do not cancel your existing policy until your new policy is approved and in force. Surrendering may involve surrender charges, loss of benefits, and tax consequences. Contact {PriorCarrier} or a tax advisor with questions.";

export const IN_FORCE_WARNING = "Do not cancel existing coverage until the new policy is in force.";

export type SurrenderConfirmations = {
  issuedInForce: boolean;
  replacementForms: boolean;
  clientRequested: boolean;
};

export function surrenderDisclaimer(priorCarrier: string): string {
  return SURRENDER_DISCLAIMER.replaceAll("{PriorCarrier}", priorCarrier.trim() || "the prior carrier");
}

export function newPolicyIsInForce(status: string): boolean {
  const key = status.trim().toLowerCase();
  return key === "active" || key === "in force" || key === "inforce" || key === "reinstated";
}

export function surrenderSendBlock(input: SurrenderConfirmations): string | null {
  if (!input.issuedInForce || !input.replacementForms || !input.clientRequested) {
    return "Confirm the replacement checks before sending a surrender guide.";
  }
  return null;
}

export function buildSurrenderGuide(input: {
  priorCarrier: string;
  priorPolicyNumber: string;
  priorInsured: string;
  priorOwner: string;
  priorFaceAmount: string;
  newPolicyStatus: string;
  agencyName: string;
}): { text: string; warning: string | null } {
  const carrierName = input.priorCarrier.trim() || "the prior carrier";
  const known = findCarrier(carrierName);
  const contact = known
    ? [
        `${known.name} customer service: ${known.phone}`,
        `Website: ${known.website}`,
        known.howToRequest,
        VERIFY_BEFORE_SENDING,
      ].join("\n")
    : `Call ${carrierName} customer service at the number on your policy or statement to request their surrender form.`;
  const warning = newPolicyIsInForce(input.newPolicyStatus) ? null : IN_FORCE_WARNING;
  const lines = [
    `${input.agencyName || "Your agent"} prepared this life insurance surrender guide for the prior policy, not for a new policy.`,
    "",
    surrenderDisclaimer(carrierName),
    "",
    warning ?? "",
    "",
    "Prior coverage",
    `Carrier: ${carrierName}`,
    `Policy number: ${input.priorPolicyNumber.trim() || "See your policy"}`,
    `Insured: ${input.priorInsured.trim() || "See your policy"}`,
    `Owner: ${input.priorOwner.trim() || "See your policy"}`,
    `Face amount: ${input.priorFaceAmount.trim() || "See your policy"}`,
    "",
    "How to request the surrender",
    "1. Call the carrier service line or sign in to the carrier portal. Use the number on your policy or statement.",
    "2. Ask for the surrender form for this policy. The owner on the policy has to sign it.",
    "3. Ask whether a notary or a signature guarantee is required.",
    "4. Ask where to send the completed form. Follow the instructions the carrier gives you.",
    "5. Ask for the cash surrender value and any surrender charge before you sign.",
    "6. A 1099-R may be issued if the surrender is taxable. Ask a tax advisor if you are unsure.",
    "7. Ask how long processing usually takes, and keep a copy of everything you send.",
    "",
    "Carrier contact",
    contact,
  ].filter((line) => line !== "");
  return { text: lines.join("\n"), warning };
}

export function packetMessage(input: { firstName: string; agentName: string; agencyName: string; link: string }): string {
  return `Hi ${input.firstName || "there"}, this is ${input.agentName || "your agent"} at ${input.agencyName || "our office"}. Here is a secure link to your life insurance document: ${input.link} It expires in 14 days.`;
}

export function surrenderMessage(input: { firstName: string; agentName: string; agencyName: string; priorCarrier: string; link: string }): string {
  return `Hi ${input.firstName || "there"}, this is ${input.agentName || "your agent"} at ${input.agencyName || "our office"}. Here is a life insurance guide for surrendering your prior ${input.priorCarrier || "carrier"} policy: ${input.link} It expires in 14 days. Do not cancel existing coverage until the new policy is in force.`;
}
