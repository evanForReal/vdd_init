declare const __BUILD__: string;
export const BUILD = __BUILD__;

// Pages serves index.html with a 10 minute cache and home-screen apps hold it longer; ask the server
// directly and reload once when a newer build is live.
async function check() {
  try {
    const r = await fetch(`./version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return;
    const { build } = await r.json();
    if (!build || build === BUILD || sessionStorage.getItem("reloaded-for") === build) return;
    sessionStorage.setItem("reloaded-for", build);
    location.reload();
  } catch {
    /* offline */
  }
}

export function watchVersion() {
  if (import.meta.env.DEV) return;
  void check();
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void check(); });
}
