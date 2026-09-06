// Kept free of imports so the browser can read these bounds without pulling
// the parser — and with it node:crypto — into the client bundle.

/** Largest OPML upload accepted, in bytes. */
export const OPML_MAX_BYTES = 1_048_576;

/** Largest number of feed outlines accepted from one file. */
export const OPML_MAX_ENTRIES = 500;
