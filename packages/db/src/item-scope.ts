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
 * Uncategorized is "not filed into a category the reader still has", not simply
 * "category_id is null".
 *
 * A category being deleted keeps its row for the length of its undo window, and
 * `buildNavigationSnapshot` already files its feeds under Uncategorized because the
 * sidebar stops listing the category the moment delete is pressed. Reading that
 * rule the same way here is what keeps the list and the count above it in
 * agreement — a subscription pointing at a vanished category would otherwise be
 * counted somewhere it could not be read.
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
