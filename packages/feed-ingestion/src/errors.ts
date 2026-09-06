export type FeedParserErrorCode =
  | "empty_input"
  | "malformed_xml"
  | "unsupported_format"
  | "missing_feed_structure"
  // OPML only: the document is well formed but lists more feeds than one
  // import accepts.
  | "too_many_entries";

export class FeedParserError extends Error {
  readonly code: FeedParserErrorCode;

  constructor(code: FeedParserErrorCode, message: string) {
    super(message);
    this.name = "FeedParserError";
    this.code = code;
  }
}
