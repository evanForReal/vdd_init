import { useSyncExternalStore } from "react";

// A Mac-class browser: room for a wide layout and a real pointer. Phones, and narrow windows, keep
// the phone layout untouched.
const media = (q: string) => {
  const m = window.matchMedia(q);
  const sub = (fn: () => void) => {
    m.addEventListener("change", fn);
    return () => m.removeEventListener("change", fn);
  };
  return () => useSyncExternalStore(sub, () => m.matches);
};
export const useDesktop = media("(min-width: 960px) and (hover: hover) and (pointer: fine)");
export const useStill = media("(prefers-reduced-motion: reduce)");

// Hash routes, so the back button works and the journal has a link of its own:
// #journal, #journal/write, #journal/notes, #journal/read/<slug>, #nutrition, ...
const sub = (fn: () => void) => {
  window.addEventListener("hashchange", fn);
  return () => window.removeEventListener("hashchange", fn);
};
export const useRoute = () => useSyncExternalStore(sub, () => location.hash.replace(/^#\/?/, ""));
export const go = (path: string) => { location.hash = path; };
