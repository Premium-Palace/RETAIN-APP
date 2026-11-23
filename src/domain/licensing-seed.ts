export type LicenseSeed = {
  state: string;
  regulator: string;
  prelicensing: string;
  exam: string;
  applicationFee: string;
  renewal: string;
  link: string;
  sourceUrl: string;
};

const NIPR = "https://nipr.com/licensing-center/state-requirements";
const NAIC = "https://content.naic.org/sites/default/files/model-law-chart-zz-8-producer-licensing-fees.pdf";
const PEARSON = "https://www.pearsonvue.com/us/en/insurance.html";
const niprFee = "NIPR adds a $5.60 transaction fee. Please verify on the state NIPR page.";

const nonresident: Record<string, string> = {
  AL: "$80 per application",
  AK: "$75 per application",
  AZ: "$120 per application",
  AR: "$70 per application",
  CA: "$188 per application",
  CO: "$68 per line of authority",
  CT: "$140 per application",
  DE: "$125 per application",
  DC: "$100 per LOA grouping",
  FL: "$50 plus $5 per line of authority",
  GA: "$100 per LOA combination plus a $20 processing fee",
  HI: "$225 per application",
  ID: "$80 per application",
  IL: "$380 per application",
  IN: "$90 per application",
  IA: "$50 per application",
  KS: "$40 per application",
  KY: "$50 per line plus a $50 application fee",
  LA: "$75 per application",
  ME: "$55 per application",
  MD: "$54 per application",
  MA: "$225, plus a $75 lead-paint surcharge when P&C is included",
  MI: "$10 per application",
  MN: "$50 plus $50 per line plus a $10 technology fee",
  MS: "$100 per application",
  MO: "$100 per application",
  MT: "$100 per application",
  NE: "Retaliatory. Mirrors the resident state fee",
  NV: "$185 per application",
  NH: "$210 per application",
  NJ: "$170 per application",
  NM: "$30 per application",
  NY: "Retaliatory. Mirrors the resident state fee",
  NC: "$44 plus $50 per line",
  ND: "$100 per application",
  OH: "$10 per line of authority",
  OK: "$100 plus a $20 service-of-process fee",
  OR: "$100 per application",
  PA: "$110 per application",
  RI: "$130 per application",
  SC: "$25 per application",
  SD: "$30 per application",
  TN: "Retaliatory. Mirrors the resident state fee",
  TX: "$50 per license type",
  UT: "$75 per application",
  VT: "Retaliatory. Mirrors the resident state fee",
  VA: "$15 per line of authority",
  WA: "$55 per application",
  WV: "$50 per application",
  WI: "$75 per line of authority",
  WY: "verify",
};

const exams: Record<string, { text: string; source: string }> = {
  ID: { text: "Pearson VUE ID Life Producer, $65", source: "https://doi.idaho.gov/industry/licensing-services/testing-and-fingerprints/" },
  IN: { text: "Pearson VUE IN Life Producer, $69", source: "https://www.in.gov/idoi/licensing/resident-licensing/examination-procedure-checklist/" },
  TN: { text: "Pearson VUE Life, $55", source: "https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/124300.pdf" },
  WV: { text: "Pearson VUE WV Life, $84", source: "https://www.wvinsurance.gov/" },
  WY: { text: "Pearson VUE Life Producer, $96", source: "https://www.pearsonvue.com/content/dam/VUE/vue/en/documents/publications/125100.pdf" },
};

const links: Record<string, { regulator: string; link: string }> = {
  AZ: { regulator: "Arizona Department of Insurance and Financial Institutions", link: "https://difi.az.gov" },
  CA: { regulator: "California Department of Insurance", link: "https://www.insurance.ca.gov" },
  CO: { regulator: "Colorado Division of Insurance", link: "https://doi.colorado.gov" },
  FL: { regulator: "Florida Department of Financial Services", link: "https://www.myfloridacfo.com/division/agents" },
  GA: { regulator: "Georgia Office of Commissioner of Insurance", link: "https://oci.georgia.gov" },
  ID: { regulator: "Idaho Department of Insurance", link: "https://doi.idaho.gov" },
  IL: { regulator: "Illinois Department of Insurance", link: "https://idoi.illinois.gov" },
  IN: { regulator: "Indiana Department of Insurance", link: "https://www.in.gov/idoi" },
  MI: { regulator: "Michigan Department of Insurance and Financial Services", link: "https://www.michigan.gov/difs" },
  NC: { regulator: "North Carolina Department of Insurance", link: "https://www.ncdoi.gov" },
  NY: { regulator: "New York Department of Financial Services", link: "https://www.dfs.ny.gov" },
  OH: { regulator: "Ohio Department of Insurance", link: "https://insurance.ohio.gov" },
  PA: { regulator: "Pennsylvania Insurance Department", link: "https://www.insurance.pa.gov" },
  TX: { regulator: "Texas Department of Insurance", link: "https://www.tdi.texas.gov" },
  WA: { regulator: "Washington Office of the Insurance Commissioner", link: "https://www.insurance.wa.gov" },
  WI: { regulator: "Wisconsin Office of the Commissioner of Insurance", link: "https://oci.wi.gov" },
  DC: { regulator: "District of Columbia Department of Insurance, Securities and Banking", link: "https://disb.dc.gov" },
};

const NAMES: [string, string][] = [
  ["AL", "Alabama"], ["AK", "Alaska"], ["AZ", "Arizona"], ["AR", "Arkansas"], ["CA", "California"],
  ["CO", "Colorado"], ["CT", "Connecticut"], ["DE", "Delaware"], ["DC", "District of Columbia"], ["FL", "Florida"],
  ["GA", "Georgia"], ["HI", "Hawaii"], ["ID", "Idaho"], ["IL", "Illinois"], ["IN", "Indiana"],
  ["IA", "Iowa"], ["KS", "Kansas"], ["KY", "Kentucky"], ["LA", "Louisiana"], ["ME", "Maine"],
  ["MD", "Maryland"], ["MA", "Massachusetts"], ["MI", "Michigan"], ["MN", "Minnesota"], ["MS", "Mississippi"],
  ["MO", "Missouri"], ["MT", "Montana"], ["NE", "Nebraska"], ["NV", "Nevada"], ["NH", "New Hampshire"],
  ["NJ", "New Jersey"], ["NM", "New Mexico"], ["NY", "New York"], ["NC", "North Carolina"], ["ND", "North Dakota"],
  ["OH", "Ohio"], ["OK", "Oklahoma"], ["OR", "Oregon"], ["PA", "Pennsylvania"], ["RI", "Rhode Island"],
  ["SC", "South Carolina"], ["SD", "South Dakota"], ["TN", "Tennessee"], ["TX", "Texas"], ["UT", "Utah"],
  ["VT", "Vermont"], ["VA", "Virginia"], ["WA", "Washington"], ["WV", "West Virginia"], ["WI", "Wisconsin"],
  ["WY", "Wyoming"],
];

export const LICENSE_SEED: LicenseSeed[] = NAMES.map(([code, name]) => {
  const known = links[code];
  const exam = exams[code];
  const fee = nonresident[code] ?? "verify";
  return {
    state: name,
    regulator: known?.regulator || `${name} Department of Insurance`,
    prelicensing: code === "ID" ? "Not required for resident producers. verify" : "Required before the resident exam in most states. Hours: verify",
    exam: exam ? `${exam.text}. verify` : "Pearson VUE, PSI, or Prometric life producer exam. Fee: verify",
    applicationFee: `Nonresident individual producer: ${fee}. ${niprFee} Resident application fee: verify on the NAIC producer fee chart.`,
    renewal: "Continuing education is usually biennial. Hour count: verify",
    link: known?.link || "",
    sourceUrl: exam?.source || NIPR,
  };
});

export const LICENSE_SOURCES = { NIPR, NAIC, PEARSON };
