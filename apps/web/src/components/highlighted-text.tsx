import { Fragment } from "react";

import { splitHighlight } from "@/lib/search-highlight";

/**
 * Renders server-delimited search text, marking matched terms. Segments become React
 * elements, never markup, so feed content can never inject HTML through a result.
 */
export function HighlightedText({ value }: { value: string }) {
  const segments = splitHighlight(value);

  return (
    <>
      {segments.map((segment, index) =>
        segment.match ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: segments are positional
          <mark
            className="rounded-sm bg-search-match px-0.5 text-search-match-foreground"
            key={index}
          >
            {segment.text}
          </mark>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: segments are positional
          <Fragment key={index}>{segment.text}</Fragment>
        ),
      )}
    </>
  );
}
