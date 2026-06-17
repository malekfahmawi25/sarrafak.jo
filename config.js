(() => {
  const localHosts = new Set(["localhost", "127.0.0.1"]);
  const defaultRenderApiOrigin = "https://sarrafak-web.onrender.com";
  const isLocalHost = localHosts.has(window.location.hostname);
  const isLocalNodeServer = isLocalHost && window.location.port === "3000";
  const isGithubPages = window.location.hostname.endsWith("github.io");

  function cleanOrigin(origin) {
    return String(origin || "").trim().replace(/\/$/, "");
  }

  function getConfiguredApiOrigin() {
    const queryOrigin = cleanOrigin(new URLSearchParams(window.location.search).get("api"));
    if (queryOrigin) {
      try {
        window.localStorage?.setItem("SARRAFAK_API_ORIGIN", queryOrigin);
      } catch {
        // Some browser/privacy modes block storage; the current URL override still works.
      }
      return queryOrigin;
    }

    try {
      return cleanOrigin(window.localStorage?.getItem("SARRAFAK_API_ORIGIN"));
    } catch {
      return "";
    }
  }

  // Live Server previews use the local API. GitHub Pages uses Render. Render uses its own origin.
  window.SARRAFAK_API_ORIGIN = getConfiguredApiOrigin() || (isLocalNodeServer
    ? ""
    : isLocalHost
      ? `${window.location.protocol}//${window.location.hostname}:3000`
      : isGithubPages
        ? defaultRenderApiOrigin
      : "");
})();
