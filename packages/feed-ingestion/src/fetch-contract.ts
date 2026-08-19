export type ResolvedAddress = {
  address: string;
  family: 4 | 6;
};

export type FetchFailureCode =
  | "invalid_url"
  | "blocked_address"
  | "redirect_policy"
  | "redirect_limit"
  | "timeout"
  | "network"
  | "not_found"
  | "server_error"
  | "http_status"
  | "response_too_large"
  | "rate_limited";

export type FeedFetchResult =
  | {
      ok: true;
      kind: "content";
      status: number;
      finalUrl: string;
      canonicalUrl: string | null;
      body: Uint8Array;
      contentType: string | null;
      etag: string | null;
      lastModified: string | null;
      retryAfterMs: number | null;
    }
  | {
      ok: true;
      kind: "not_modified";
      status: 304;
      finalUrl: string;
      canonicalUrl: string | null;
      etag: string | null;
      lastModified: string | null;
    }
  | {
      ok: false;
      code: FetchFailureCode;
      url: string;
      status?: number;
      retryAfterMs?: number;
    };
