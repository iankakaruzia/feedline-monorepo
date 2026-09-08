export { normalizeCanonicalUrl } from "./canonical-url.js";
export type {
  EntryIdentityKind,
  FeedDiagnostic,
  FeedFormat,
  FeedInput,
  ParsedEntry,
  ParsedFeed,
  ParseFeedOptions,
} from "./contract.js";
export { FeedParserError } from "./errors.js";
export type {
  FeedFetchResult,
  FetchFailureCode,
  ResolvedAddress,
} from "./fetch-contract.js";
export type {
  AddressResolver,
  FeedFetchGatewayOptions,
} from "./fetch-gateway.js";
export { FeedFetchGateway } from "./fetch-gateway.js";
export type { FetchLimiter, FetchLimits } from "./fetch-limits.js";
export { createFetchLimiter } from "./fetch-limits.js";
export type {
  HttpRequestInput,
  HttpResponse,
  HttpTransport,
} from "./http-transport.js";
export { createNodeHttpTransport } from "./http-transport.js";
export { createNodeAddressResolver } from "./node-dns.js";
export type { NormalizeContentOptions } from "./normalize-content.js";
export {
  normalizeHtmlContent,
  normalizePlainTextSummary,
} from "./normalize-content.js";
export { parseFeed } from "./parse-feed.js";
export type { OpmlEntry, OpmlParseResult } from "./parse-opml.js";
export {
  OPML_MAX_BYTES,
  OPML_MAX_ENTRIES,
  parseOpml,
} from "./parse-opml.js";
export type { RefreshFailureClass } from "./refresh-policy.js";
export {
  calculateRetryAt,
  classifyFetchFailure,
  DEFAULT_REFRESH_INTERVAL_SECONDS,
  getRefreshDemand,
} from "./refresh-policy.js";
export type {
  OpmlExportCategory,
  OpmlExportDocument,
  OpmlExportFeed,
} from "./serialize-opml.js";
export { serializeOpml } from "./serialize-opml.js";
export { validateFeedUrl, validateResolvedAddresses } from "./url-policy.js";
export { createItemFingerprint, createLegacyItemFingerprint } from "./xml.js";
