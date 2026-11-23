export type RankRow = { id: string; name: string; premium: number; policies: number };

export function rankByPremium(rows: RankRow[]): (RankRow & { rank: number })[] {
  return [...rows]
    .sort((a, b) => b.premium - a.premium || a.name.localeCompare(b.name))
    .map((row, index) => ({ ...row, rank: index + 1 }));
}
