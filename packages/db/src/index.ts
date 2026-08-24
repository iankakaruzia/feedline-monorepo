import { env } from "@feedline-monorepo/env/server";
import { drizzle } from "drizzle-orm/node-postgres";
import { createFeedRepository } from "./feed-repository";
import * as schema from "./schema";

export { createFeedRepository } from "./feed-repository";

export function createDb() {
  return drizzle(env.DATABASE_URL, { schema });
}

export const db = createDb();
export const feedRepository = createFeedRepository(db);
