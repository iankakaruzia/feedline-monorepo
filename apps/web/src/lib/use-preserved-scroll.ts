import { useEffect, useLayoutEffect, useRef } from "react";

export function usePreservedScroll({
  key,
  getContainer,
  focusSelector,
}: {
  key: string;
  getContainer: () => HTMLElement | null;
  focusSelector?: string;
}) {
  const ratioRef = useRef(0);
  const lastKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const container = getContainer();
    if (!container) return;
    const handleScroll = () => {
      const scrollable = container.scrollHeight - container.clientHeight;
      ratioRef.current = scrollable > 0 ? container.scrollTop / scrollable : 0;
    };
    handleScroll();
    container.addEventListener("scroll", handleScroll, { passive: true });
    return () => container.removeEventListener("scroll", handleScroll);
  }, [getContainer]);

  useLayoutEffect(() => {
    const previousKey = lastKeyRef.current;
    lastKeyRef.current = key;
    if (previousKey === null || previousKey === key) return;

    const container = getContainer();
    if (!container) return;

    const target = focusSelector
      ? container.querySelector(focusSelector)
      : null;
    if (target) {
      target.scrollIntoView({ block: "nearest" });
      return;
    }

    const scrollable = container.scrollHeight - container.clientHeight;
    if (scrollable <= 0) return;
    container.scrollTop = ratioRef.current * scrollable;
  }, [key, getContainer, focusSelector]);
}
