export type Sql = {
  all<T>(query: string, params?: unknown[]): Promise<T[]>;
  get<T>(query: string, params?: unknown[]): Promise<T | undefined>;
  run(query: string, params?: unknown[]): Promise<void>;
};

export function fromD1(db: D1Database): Sql {
  return {
    async all<T>(query: string, params: unknown[] = []) {
      const result = await db.prepare(query).bind(...params).all<T>();
      return result.results ?? [];
    },
    async get<T>(query: string, params: unknown[] = []) {
      const row = await db.prepare(query).bind(...params).first<T>();
      return row ?? undefined;
    },
    async run(query: string, params: unknown[] = []) {
      await db.prepare(query).bind(...params).run();
    },
  };
}
