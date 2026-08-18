export type FeedParserErrorCode =
  | "empty_input"
  | "malformed_xml"
  | "unsupported_format"
  | "missing_feed_structure";

export class FeedParserError extends Error {
  readonly code: FeedParserErrorCode;

  constructor(code: FeedParserErrorCode, message: string) {
    super(message);
    this.name = "FeedParserError";
    this.code = code;
  }
}
