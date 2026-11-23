export type DirectorySeed = { name: string; phones: string; hours: string; emails: string; lines: string };

export const CARRIER_DIRECTORY_SEED: DirectorySeed[] = [
  { name: "Aflac", phones: "(877) 772-3522", hours: "Mon-Fri 8:00 AM-5:00 PM ET", emails: "", lines: "" },
  { name: "American Home Life", phones: "(833) 504-0334", hours: "Mon-Fri 8:00 AM-5:00 PM CT", emails: "AMHinformation@aetna.com", lines: "" },
  { name: "Baltimore Life", phones: "(877) 533-2468", hours: "Mon-Fri 9:00 AM-5:00 PM ET", emails: "cmct@baltlife.com", lines: "" },
  { name: "Chubb", phones: "(800) 490-1322", hours: "Mon-Fri 8:00 AM-6:00 PM CT", emails: "", lines: "Combined / Chubb" },
  { name: "F&G", phones: "(800) 445-6758", hours: "Mon-Fri 8:00 AM-6:00 PM CT", emails: "Life.Sales@fglife.com", lines: "" },
  { name: "Foresters", phones: "(866) 466-7166", hours: "Mon-Fri 9:00 AM-6:00 PM ET", emails: "producerservices@foresters.com", lines: "" },
  { name: "Gerber", phones: "(800) 426-4947", hours: "Mon-Fri 9:00 AM-5:30 PM ET", emails: "GLIC.Appointment.Status@gerberlife.com", lines: "Gerber Life" },
  { name: "Guarantee Trust Life", phones: "(800) 323-6907", hours: "Mon-Fri 8:00 AM-5:00 PM CT", emails: "agency@gtlic.com", lines: "GTL" },
  { name: "Illinois Mutual", phones: "(800) 437-7355", hours: "", emails: "Sales@IllinoisMutual.com; cmzampini@illinoismutual.com", lines: "Support: Sales@IllinoisMutual.com; Contracting: cmzampini@illinoismutual.com" },
  { name: "KCL", phones: "(800) 572-2467", hours: "", emails: "", lines: "Kansas City Life" },
  { name: "Lafayette", phones: "(866) 937-5542", hours: "", emails: "LLICsalesdevelopment@llic.com", lines: "" },
  { name: "Liberty", phones: "(214) 245-5292; (800) 731-4300", hours: "Mon-Fri 8:00 AM-5:00 PM CT", emails: "agentsupport@lbig.com; contracting@libertybankerslife.com", lines: "Agent support (214) 245-5292; Contracting (800) 731-4300" },
  { name: "NLG", phones: "(800) 732-8939", hours: "Mon-Fri 8:00 AM-4:45 PM ET", emails: "NLGSalesDesk@nationallife.com", lines: "National Life Group" },
  { name: "New Bridge", phones: "(866) 830-2181", hours: "", emails: "licensing@cgic.com; contracting+NB@emcnl.com", lines: "Final expense support (866) 830-2181; Term contracting (EMC): contracting+NB@emcnl.com" },
  { name: "Pekin", phones: "(309) 478-2131", hours: "", emails: "brokeragencyservices@pekininsurance.com", lines: "" },
  { name: "Royal Neighbors", phones: "(309) 788-4561", hours: "Mon-Fri 8:00 AM-5:00 PM CT", emails: "salessupport@royalneighbors.org", lines: "" },
  { name: "Transamerica", phones: "(877) 234-4848", hours: "Mon-Fri 8:00 AM-7:00 PM ET", emails: "tlp-crcontractadmin@transamerica.com", lines: "" },
  { name: "Trinity", phones: "(866) 211-0811", hours: "Mon-Fri 8:00 AM-4:30 PM CT", emails: "contracting@firsttrinityfinancial.com", lines: "Trinity / Family Benefit" },
  { name: "United Home Life", phones: "(800) 428-3001", hours: "Mon-Fri 8:00 AM-5:00 PM CT", emails: "uhl.contracting@unitedhomelife.com", lines: "" },
];

export const BLANK_DIRECTORY_CARRIERS = [
  "Aetna",
  "American Amicable",
  "Americo",
  "Columbus Life",
  "Corebridge",
  "Ethos",
  "Mutual of Omaha",
  "Physicians Mutual",
];
