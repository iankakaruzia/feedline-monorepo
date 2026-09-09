import { env } from "@feedline-monorepo/env/server";
import { drizzle } from "drizzle-orm/node-postgres";
import { createBookmarkRepository } from "./bookmark-repository";
import { createCategoryRepository } from "./category-repository";
import { createDigestRepository } from "./digest-repository";
import { createFeedRepository } from "./feed-repository";
import { createNavigationRepository } from "./navigation-repository";
import { createRefreshRepository } from "./refresh-repository";
import * as schema from "./schema";
import { createVisitRepository } from "./visit-repository";

export {
  decodeSavedCursor,
  encodeSavedCursor,
  fingerprintSavedScope,
  resolveSavedAt,
  type SavedItemsInput,
  type SavedSort,
  type SetBookmarkInput,
  savedItemsInputSchema,
  setBookmarkInputSchema,
} from "./bookmark-pagination";
export { createBookmarkRepository } from "./bookmark-repository";
export {
  CATEGORY_NAME_MAX_LENGTH,
  createCategoryRepository,
  normalizeImportedCategoryName,
  reindexCategories,
} from "./category-repository";
export {
  createDigestRepository,
  type DigestCandidate,
  type DigestCategoryTotal,
} from "./digest-repository";
export {
  compareItemOrder,
  createFeedRepository,
  SubscriptionNotFoundError,
} from "./feed-repository";
export {
  createGuestAccountTransferService,
  type GuestAccountTransferInput,
  type GuestAccountTransferService,
  type GuestTransferStep,
} from "./guest-account-transfer";
export {
  decodeItemCursor,
  encodeItemCursor,
  ITEM_PAGE_SIZE,
  itemDestinationSchema,
  itemDetailInputSchema,
  itemNavigationInputSchema,
  itemPageCursorSchema,
  itemPageInputSchema,
  markAllAsReadInputSchema,
  setItemReadStateInputSchema,
  undoReadStateInputSchema,
} from "./item-pagination";
export { searchItemsInputSchema } from "./item-search";
export {
  buildNavigationSnapshot,
  createNavigationRepository,
  formatCount,
  NavigationResourceNotFoundError,
} from "./navigation-repository";
export { createRefreshRepository } from "./refresh-repository";
export { createVisitRepository } from "./visit-repository";

export function createDb() {
  return drizzle(env.DATABASE_URL, { schema });
}

export const db = createDb();
export const feedRepository = createFeedRepository(db);
export const navigationRepository = createNavigationRepository(db);
export const refreshRepository = createRefreshRepository(db);
export const categoryRepository = createCategoryRepository(db);
export const bookmarkRepository = createBookmarkRepository(db);
export const digestRepository = createDigestRepository(db);
export const visitRepository = createVisitRepository(db);
