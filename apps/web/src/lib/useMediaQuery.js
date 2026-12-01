import { useCallback, useSyncExternalStore } from "react";

/** Below Tailwind's `sm` (640px): phones, where confirmations open as bottom sheets (decision 61). */
export const PHONE_QUERY = "(max-width: 639.98px)";

const hasMatchMedia = () => typeof window !== "undefined" && typeof window.matchMedia === "function";

/**
 * Whether a CSS media query matches, kept in sync when the window is resized or rotated.
 * Without `window.matchMedia` (jsdom, very old browsers) it returns false, i.e. the desktop layout.
 */
export function useMediaQuery(query) {
  const subscribe = useCallback(
    (onChange) => {
      if (!hasMatchMedia()) return () => {};
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => (hasMatchMedia() ? window.matchMedia(query).matches : false),
    () => false,
  );
}
