import {
  type DigestCandidate,
  type DigestCategoryTotal,
  digestRepository,
  visitRepository,
} from "@feedline-monorepo/db";

import {
  DIGEST_PER_SOURCE_CAP,
  resolveDigestWindow,
  selectDigestHighlights,
} from "../digest";
import { protectedProcedure, router } from "../index";

export const digestRouter = router({
  /**
   * Guests read the digest, for the reason `opml.export` and
   * `ingestion.refresh` already recorded: someone evaluating Feedline who will
   * never create an account should still see the feature work. What they do
   * not get is a remembered visit — `createContext` writes `reader_visit` only
   * for registered readers, so a guest's window is computed fresh every time
   * and nothing about them outlives the browser session.
   */
  get: protectedProcedure.query(async ({ ctx }) => {
    const visit = ctx.isGuest
      ? null
      : await visitRepository.readVisit(ctx.ownerId);
    const digestWindow = resolveDigestWindow({
      now: new Date(),
      previousVisitEndedAt: visit?.previousVisitEndedAt ?? null,
      isGuest: ctx.isGuest,
    });

    const { candidates, totals } = await digestRepository.listDigestCandidates({
      ownerId: ctx.ownerId,
      since: digestWindow.start,
      perSourceCap: DIGEST_PER_SOURCE_CAP,
    });

    const newItemCount = totals.reduce(
      (sum, total) => sum + total.newItemCount,
      0,
    );

    return {
      window: digestWindow,
      newItemCount,
      categoryCount: totals.length,
      sections: buildSections(candidates, totals),
      // Only asked when the digest is empty, and only to tell "you follow
      // nothing yet" apart from "nothing arrived while you were away".
      hasSubscriptions:
        newItemCount > 0 ||
        (await digestRepository.countSubscriptions(ctx.ownerId)) > 0,
    };
  }),
});

function buildSections(
  candidates: DigestCandidate[],
  totals: DigestCategoryTotal[],
) {
  const grouped = new Map<string | null, DigestCandidate[]>();
  for (const candidate of candidates) {
    const bucket = grouped.get(candidate.categoryId);
    if (bucket) bucket.push(candidate);
    else grouped.set(candidate.categoryId, [candidate]);
  }

  // The totals decide which sections exist and in what order, and every "6 of
  // 31" reads from them, so a section can never claim a count its own query
  // did not produce.
  const ordered = [...totals].sort(compareSections);
  const selected = selectDigestHighlights(
    ordered.map((total) => ({
      categoryId: total.categoryId,
      items: grouped.get(total.categoryId) ?? [],
    })),
  );
  const selectedByCategory = new Map(
    selected.map((section) => [section.categoryId, section.items]),
  );

  return ordered.flatMap((total) => {
    const items = selectedByCategory.get(total.categoryId);
    if (!items?.length) return [];
    return [
      {
        categoryId: total.categoryId,
        name: total.name ?? "Uncategorized",
        newItemCount: total.newItemCount,
        items,
      },
    ];
  });
}

/** Sidebar order: categories by their own position, uncategorized last. */
function compareSections(
  left: Pick<DigestCategoryTotal, "categoryId" | "position">,
  right: Pick<DigestCategoryTotal, "categoryId" | "position">,
) {
  if (left.categoryId === null) return right.categoryId === null ? 0 : 1;
  if (right.categoryId === null) return -1;
  return (left.position ?? 0) - (right.position ?? 0);
}
