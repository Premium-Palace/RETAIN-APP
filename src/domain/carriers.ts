export type CarrierContact = {
  name: string;
  phone: string;
  website: string;
  howToRequest: string;
  portalUrl?: string;
};

export const VERIFY_BEFORE_SENDING = "Verify this phone number and website before sending. Retain does not publish form numbers or mailing addresses.";

export const VERIFY_PORTAL = "Verify this portal address before you use it.";

export const CARRIER_DIRECTORY: CarrierContact[] = [
  { name: "New York Life", phone: "800-225-5695", website: "https://www.newyorklife.com", howToRequest: "Ask customer service or the online account portal for the cash surrender form." },
  { name: "MassMutual", phone: "800-272-2216", website: "https://www.massmutual.com", howToRequest: "Ask customer service or the online account portal for the cash surrender form." },
  { name: "Guardian", phone: "800-441-6455", website: "https://www.guardianlife.com", howToRequest: "Ask customer service or the online account portal for the cash surrender form." },
  { name: "Prudential", phone: "800-778-2255", website: "https://www.prudential.com", howToRequest: "Ask customer service or the online account portal for the cash surrender form." },
  { name: "MetLife", phone: "800-638-5433", website: "https://www.metlife.com", howToRequest: "Ask customer service or the online account portal for the cash surrender form." },
  { name: "John Hancock", phone: "800-732-5543", website: "https://www.johnhancock.com", howToRequest: "Ask customer service or the online account portal for the cash surrender form." },
  { name: "Pacific Life", phone: "800-347-7787", website: "https://www.pacificlife.com", howToRequest: "Ask customer service or the online account portal for the cash surrender form." },
  { name: "Transamerica", phone: "800-797-2643", website: "https://www.transamerica.com", howToRequest: "Ask customer service or the online account portal for the cash surrender form." },
  { name: "Mutual of Omaha", phone: "800-775-6000", website: "https://www.mutualofomaha.com", howToRequest: "Ask customer service or the online account portal for the cash surrender form.", portalUrl: "https://accounts.mutualofomaha.com/" },
  { name: "Protective", phone: "800-866-9933", website: "https://www.protective.com", howToRequest: "Ask customer service or the online account portal for the cash surrender form." },
  { name: "Nationwide", phone: "800-848-6331", website: "https://www.nationwide.com", howToRequest: "Ask customer service or the online account portal for the cash surrender form." },
  { name: "State Farm", phone: "800-782-8332", website: "https://www.statefarm.com", howToRequest: "Ask the agent of record or customer service for the cash surrender form." },
];

export function findCarrier(name: string): CarrierContact | undefined {
  const key = name.trim().toLowerCase();
  if (!key) return undefined;
  return CARRIER_DIRECTORY.find((carrier) => carrier.name.toLowerCase() === key || key.includes(carrier.name.toLowerCase()));
}

export const STARTER_CARRIERS: { name: string; portalUrl: string }[] = [
  { name: "Aetna", portalUrl: "https://www.aetnaseniorproducts.com/ssi/" },
  { name: "Mutual of Omaha", portalUrl: "https://accounts.mutualofomaha.com/" },
  { name: "TruStage", portalUrl: "https://www.trustage.com/login" },
  { name: "Transamerica", portalUrl: "" },
  { name: "American Amicable", portalUrl: "" },
  { name: "Gerber Life", portalUrl: "" },
  { name: "Baltimore Life", portalUrl: "" },
  { name: "United Home Life", portalUrl: "" },
  { name: "Royal Neighbors of America", portalUrl: "" },
  { name: "Foresters Financial", portalUrl: "" },
];

export function portalForCarrier(name: string): string {
  const starter = STARTER_CARRIERS.find((carrier) => carrier.name.toLowerCase() === name.trim().toLowerCase());
  if (starter?.portalUrl) return starter.portalUrl;
  return findCarrier(name)?.portalUrl ?? "";
}
