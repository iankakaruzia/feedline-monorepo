import { and, eq, isNull, or, sql } from "drizzle-orm";

import type { ItemDestination } from "./item-pagination";
import { category, subscription } from "./schema";

/**
 * The rows a destination is made of, always inside the owner's own library.
 *
 * Lives here rather than beside its first caller because the item list, search,
 * item navigation, mark-all-as-read and refresh status all mean the same thing by
 * "this destination". `refresh_repository` used to keep its own copy of the
 * ternary, which is one place to forget when a destination is added.
 */
export function buildItemScopePredicate(
  ownerId: string,
  destination: ItemDestination,
) {
  return and(
    eq(subscription.ownerId, ownerId),
    destination.feedId
      ? eq(subscription.feedId, destination.feedId)
      : destination.categoryId
        ? eq(subscription.categoryId, destination.categoryId)
        : destination.uncategorized
          ? isNotFiledInLiveCategory()
          : undefined,
  );
}

/**
 * Uncategorized is "not filed into a category the reader still has", which is
 * wider than "category_id is null".
 *
 * A category being deleted keeps its row for the length of its undo window while
 * leaving the sidebar at once, so `buildNavigationSnapshot` counts its feeds under
 * Uncategorized for that window. Reading the rule the same way here keeps the list
 * and the count above it in agreement.
 */
function isNotFiledInLiveCategory() {
  return or(
    isNull(subscription.categoryId),
    sql`not exists (
      select 1
      from ${category}
      where ${category.id} = ${subscription.categoryId}
        and ${category.pendingDeleteAt} is null
    )`,
  );
}
