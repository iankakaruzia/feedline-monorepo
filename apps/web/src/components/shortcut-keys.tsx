import { type ChordSequence, formatChord } from "@/lib/shortcuts";

/** Read once: nobody changes keyboard hardware mid-session. */
const IS_APPLE_PLATFORM =
  typeof navigator !== "undefined" &&
  /mac|iphone|ipad|ipod/i.test(navigator.userAgent);

/**
 * One way to press a shortcut, written out.
 *
 * The keys of a sequence sit side by side with a hair of space, so `g h` reads
 * as two presses in order rather than as one combination.
 */
export function ShortcutSequence({
  sequence,
  className = "",
}: {
  sequence: ChordSequence;
  className?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-1 ${className}`}>
      {sequence.map((token) => (
        <kbd
          className="inline-flex min-w-6 items-center justify-center rounded border bg-muted px-1.5 py-0.5 font-mono font-normal text-[0.6875rem] text-muted-foreground leading-none"
          key={token}
        >
          {formatChord(token, IS_APPLE_PLATFORM)}
        </kbd>
      ))}
    </span>
  );
}

/** Every way to press one shortcut, as alternatives. */
export function ShortcutSequences({
  sequences,
}: {
  sequences: readonly ChordSequence[];
}) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {sequences.map((sequence, index) => (
        <span
          className="inline-flex items-center gap-1.5"
          key={sequence.join("+")}
        >
          {index > 0 ? (
            <span className="text-muted-foreground text-xs">or</span>
          ) : null}
          <ShortcutSequence sequence={sequence} />
        </span>
      ))}
    </span>
  );
}
