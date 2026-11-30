const localHosts = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

window.GOODSCORES_CONFIG = Object.freeze({
  examTargetYear: 2027,
  apiBaseUrl: localHosts.has(window.location.hostname)
    ? `${window.location.origin}/goodscores-prep-api/public`
    : "https://leadstar.com.ng/utme/public"
});
