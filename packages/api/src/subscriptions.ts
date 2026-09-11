import type {
  FeedFetchResult,
  ParsedFeed,
} from "@feedline-monorepo/feed-ingestion";
import { parseFeed } from "@feedline-monorepo/feed-ingestion";
import { z } from "zod";

export const updateSubscriptionInputSchema = z.object({
  subscriptionId: z.string().uuid(),
  customTitle: z
    .string()
    .trim()
    .max(120)
    .transform((value) => value || null)
    .nullable(),
  categoryId: z.string().uuid().nullable().optional(),
});

export const removeSubscriptionInputSchema = z.object({
  subscriptionId: z.string().uuid(),
});

export type SubscriptionMetadata = {
  feedId: string;
  title: string;
  description: string | null;
  canonicalUrl: string;
  siteUrl: string | null;
  iconUrl: string;
};

export type SubscriptionResult = SubscriptionMetadata & {
  status: "added" | "duplicate";
};

export class SubscriptionError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "SubscriptionError";
    this.code = code;
  }
}

type Repository = {
  upsertFeed(input: {
    ownerId: string;
    sourceUrl: string;
    parsedFeed: ParsedFeed;
    categoryId?: string | null;
    fetchedAt?: Date;
  }): Promise<{
    feedId: string;
    subscriptionCreated: boolean;
    insertedCount: number;
    updatedCount: number;
  }>;
};

type Gateway = {
  fetch(input: { url: string }): Promise<FeedFetchResult>;
};

export function createSubscriptionService(deps: {
  gateway: Gateway;
  parse?: typeof parseFeed;
  repository: Repository;
}) {
  return {
    async subscribe(input: {
      ownerId: string;
      url: string;
      /** Applied only when the subscription is created; a duplicate keeps its own. */
      categoryId?: string | null;
    }): Promise<SubscriptionResult> {
      const result = await deps.gateway.fetch({ url: input.url });
      if (!result.ok) throw fetchError(result);
      if (result.kind !== "content") {
        throw new SubscriptionError(
          "not_a_feed",
          "The feed returned no content to validate.",
        );
      }

      let parsed: ParsedFeed;
      try {
        parsed = (deps.parse ?? parseFeed)(result.body, {
          sourceUrl: result.finalUrl,
        });
      } catch (error) {
        const code =
          error && typeof error === "object" && "code" in error
            ? String(error.code)
            : "invalid_feed";
        throw new SubscriptionError(
          code,
          code === "unsupported_format"
            ? "That URL does not contain an RSS or Atom feed."
            : "The feed XML could not be validated.",
        );
      }

      const sourceUrl = result.canonicalUrl ?? result.finalUrl;
      const saved = await deps.repository.upsertFeed({
        ownerId: input.ownerId,
        sourceUrl,
        parsedFeed: parsed,
        categoryId: input.categoryId ?? null,
        fetchedAt: new Date(),
      });
      const canonicalUrl = sourceUrl;
      return {
        status: saved.subscriptionCreated ? "added" : "duplicate",
        feedId: saved.feedId,
        title: parsed.title,
        description: parsed.description,
        canonicalUrl,
        siteUrl: parsed.siteUrl,
        iconUrl:
          parsed.iconUrl ??
          (parsed.siteUrl
            ? `${new URL(parsed.siteUrl).origin}/favicon.ico`
            : `${new URL(canonicalUrl).origin}/favicon.ico`),
      };
    },
  };
}

function fetchError(result: Extract<FeedFetchResult, { ok: false }>) {
  const messages: Record<string, string> = {
    invalid_url: "Enter a valid HTTP(S) feed URL.",
    blocked_address: "This feed URL cannot be reached safely.",
    timeout: "The feed took too long to respond.",
    not_found: "The feed URL could not be found.",
    server_error: "The feed server is temporarily unavailable.",
    response_too_large: "The feed is too large to import.",
    redirect_limit: "The feed redirected too many times.",
    redirect_policy: "The feed redirect could not be followed safely.",
    rate_limited: "The feed service is busy. Try again shortly.",
    network: "The feed could not be reached.",
    http_status: "The feed server returned an error.",
    unsupported_format: "That URL does not contain an RSS or Atom feed.",
  };
  return new SubscriptionError(
    result.code,
    messages[result.code] ?? "The feed could not be loaded.",
  );
}
