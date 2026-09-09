import { useNavigate } from "@tanstack/react-router";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { CommandPalette } from "@/components/command-palette";
import { ShortcutHelp } from "@/components/shortcut-help";
import {
  type PendingPrefix,
  resolveShortcut,
  type ShortcutId,
} from "@/lib/shortcuts";

/**
 * The item shortcuts a screen answers to while it is on screen.
 *
 * Every screen resolves its own target — a list uses the row holding focus, the
 * reader uses the article it is showing — so the provider dispatches an intent
 * and never needs to know what a "current item" is.
 */
export type ShortcutSurface = {
  next?: () => void;
  previous?: () => void;
  open?: () => void;
  toggleRead?: () => void;
  toggleBookmark?: () => void;
};

/**
 * A surface is read through a function rather than handed over once, so a screen
 * may answer to different keys as its own state changes — the reader stops
 * offering `j` the moment the split pane appears beside it — without
 * re-registering.
 */
export type ShortcutSurfaceSource = () => ShortcutSurface;

type ShortcutsContextValue = {
  /** Adds a surface to the stack until the returned function removes it. */
  registerSurface: (source: ShortcutSurfaceSource) => () => void;
  openHelp: () => void;
};

const ShortcutsContext = createContext<ShortcutsContextValue | null>(null);

export function useShortcuts() {
  const value = useContext(ShortcutsContext);
  if (!value) {
    throw new Error("useShortcuts must be used inside a ShortcutsProvider");
  }
  return value;
}

type Overlay = "none" | "help" | "palette";

/**
 * The one keyboard listener in the application.
 *
 * A listener per shortcut would mean every screen racing to claim the same
 * keystroke, and no single place that could say what a key means. One listener
 * asks `resolveShortcut` and dispatches the answer: destinations it handles
 * itself, item shortcuts it hands to whichever screen is showing items.
 */
export function ShortcutsProvider({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const [overlay, setOverlay] = useState<Overlay>("none");

  const surfacesRef = useRef<ShortcutSurfaceSource[]>([]);
  const pendingRef = useRef<PendingPrefix>(null);
  const overlayRef = useRef<Overlay>("none");
  useEffect(() => {
    overlayRef.current = overlay;
  }, [overlay]);

  const registerSurface = useCallback((source: ShortcutSurfaceSource) => {
    surfacesRef.current = [...surfacesRef.current, source];
    return () => {
      surfacesRef.current = surfacesRef.current.filter(
        (candidate) => candidate !== source,
      );
    };
  }, []);

  /**
   * Hands an intent to the most recent surface that answers to it, and to the
   * one under it otherwise.
   *
   * Split view is why this is a stack and not a slot: the list and the reader are
   * on screen together, `s` means the article being read while `j` means the next
   * row, and each screen says which keys are its own by which handlers it offers.
   */
  const dispatch = useCallback((action: keyof ShortcutSurface) => {
    const surfaces = surfacesRef.current;
    for (let index = surfaces.length - 1; index >= 0; index -= 1) {
      const handler = surfaces[index]?.()[action];
      if (handler) {
        handler();
        return;
      }
    }
  }, []);

  // `/` reaches search from anywhere: it focuses the field when search is already
  // on screen, and otherwise opens the search page, which focuses its own field.
  const focusSearch = useCallback(() => {
    const input = document.querySelector<HTMLInputElement>(
      "[data-search-input]",
    );
    if (input) {
      input.focus();
      input.select();
      return;
    }
    void navigate({ to: "/search" });
  }, [navigate]);

  const run = useCallback(
    (id: ShortcutId) => {
      switch (id) {
        case "open-palette":
          setOverlay((current) => (current === "palette" ? "none" : "palette"));
          return;
        case "open-help":
          setOverlay("help");
          return;
        case "focus-search":
          focusSearch();
          return;
        case "go-home":
          void navigate({ to: "/dashboard" });
          return;
        case "go-saved":
          void navigate({ to: "/saved" });
          return;
        case "go-feeds":
          void navigate({ to: "/feeds" });
          return;
        case "next-item":
          dispatch("next");
          return;
        case "previous-item":
          dispatch("previous");
          return;
        case "open-item":
          dispatch("open");
          return;
        case "toggle-read":
          dispatch("toggleRead");
          return;
        case "toggle-bookmark":
          dispatch("toggleBookmark");
          return;
      }
    },
    [dispatch, focusSearch, navigate],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const resolution = resolveShortcut(event, pendingRef.current, Date.now());
      pendingRef.current = resolution.pending;
      if (resolution.handled) event.preventDefault();
      if (!resolution.id) return;

      // An open dialog owns the keyboard. The palette chord is the exception, so
      // the key that opened it also closes it.
      if (overlayRef.current !== "none" && resolution.id !== "open-palette") {
        return;
      }
      run(resolution.id);
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [run]);

  const value = useMemo(
    () => ({
      registerSurface,
      openHelp: () => setOverlay("help"),
    }),
    [registerSurface],
  );

  return (
    <ShortcutsContext.Provider value={value}>
      {children}
      <CommandPalette
        onOpenChange={(open) => setOverlay(open ? "palette" : "none")}
        open={overlay === "palette"}
      />
      <ShortcutHelp
        onOpenChange={(open) => setOverlay(open ? "help" : "none")}
        open={overlay === "help"}
      />
    </ShortcutsContext.Provider>
  );
}
