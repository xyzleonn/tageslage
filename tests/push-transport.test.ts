import { expect, it } from "vitest";
import { generateVAPIDKeys, sendNotification } from "web-push";

it("can load the actual Web Push v4 named sender and generate a valid key pair", () => {
  expect(typeof sendNotification).toBe("function");
  const pair = generateVAPIDKeys();
  expect(Buffer.from(pair.publicKey, "base64url")).toHaveLength(65);
  expect(Buffer.from(pair.privateKey, "base64url")).toHaveLength(32);
});
