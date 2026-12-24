import { describe, expect, it } from "vitest";
import { isBrowserPushEndpoint } from "../src/lib/push/endpoint";

describe("browser push endpoint validation", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/subscription",
    "https://updates.push.services.mozilla.com/wpush/v2/subscription",
    "https://web.push.apple.com/Qabc",
    "https://wns2-am3p.notify.windows.com/w/?token=xyz",
  ])("accepts %s", (endpoint) => expect(isBrowserPushEndpoint(endpoint)).toBe(true));

  it.each([
    "https://fcm.googleapis.com.evil.example/fcm/send/subscription",
    "https://evilpush.apple.com/Qabc",
    "https://evil.example/?next=web.push.apple.com",
    "https://fcm.googleapis.com@evil.example/subscription",
    "https://user@fcm.googleapis.com/subscription",
    "http://web.push.apple.com/subscription",
    "https://web.push.apple.com:444/subscription",
    "https://web.push.apple.com/subscription#extra",
    "https://fcm.googleapis.com/",
    "https://127.0.0.1/push",
    "invalid",
  ])("rejects %s", (endpoint) => expect(isBrowserPushEndpoint(endpoint)).toBe(false));
});
