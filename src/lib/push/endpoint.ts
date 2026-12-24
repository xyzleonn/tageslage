/** A subscriber controls this URL; only browser push services may receive requests. */
export function isBrowserPushEndpoint(endpoint: string): boolean {
  if (endpoint.length > 2048) return false;
  try {
    const url = new URL(endpoint);
    if (
      url.protocol !== "https:" || url.port || url.username || url.password ||
      url.hash || url.pathname === "/"
    ) return false;
    const host = url.hostname;
    return host === "fcm.googleapis.com" ||
      host === "updates.push.services.mozilla.com" ||
      host === "push.services.mozilla.com" ||
      host.endsWith(".push.apple.com") ||
      host.endsWith(".notify.windows.com");
  } catch {
    return false;
  }
}
