export type FeedFormat = "rss2" | "atom1" | "rss1";
export type EntryIdentityKind = "guid" | "url" | "fingerprint";

export type FeedDiagnostic = {
  code: string;
  message: string;
};

export type ParsedEntry = {
  identity: string;
  identityKind: EntryIdentityKind;
  legacyFingerprint?: string;
  url: string | null;
  title: string;
  author: string | null;
  publishedAt: Date | null;
  summary: string | null;
  contentHtml: string | null;
};

export type ParsedFeed = {
  format: FeedFormat;
  title: string;
  description: string | null;
  siteUrl: string | null;
  iconUrl: string | null;
  entries: ParsedEntry[];
  diagnostics: FeedDiagnostic[];
};

export type ParseFeedOptions = {
  sourceUrl?: string;
};

export type FeedInput = string | Uint8Array;
