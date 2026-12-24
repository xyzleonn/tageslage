import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { pushSubscriptions } from "@/db/schema";
import { isBrowserPushEndpoint } from "@/lib/push/endpoint";

export function isWebPushConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY,
  );
}

export async function sendPushToUser(
  userId: number,
  payload: { title: string; body: string; url: string },
  options?: { endpoint: string; ttl?: number },
): Promise<{ sent: number; failed: number }> {
  if (!isWebPushConfigured()) {
    return { sent: 0, failed: 0 };
  }

  const { sendNotification } = await import("web-push");

  const vapidDetails = {
    subject: process.env.VAPID_SUBJECT || "mailto:admin@tageslage.local",
    publicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
    privateKey: process.env.VAPID_PRIVATE_KEY!,
  };

  const subs = await db
    .select()
    .from(pushSubscriptions)
    .where(and(
      eq(pushSubscriptions.userId, userId),
      options ? eq(pushSubscriptions.endpoint, options.endpoint) : undefined,
    ));

  let sent = 0;
  let failed = 0;

  for (const sub of subs) {
    if (!isBrowserPushEndpoint(sub.endpoint)) {
      failed += 1;
      continue;
    }
    try {
      await sendNotification(
        {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        },
        JSON.stringify(payload),
        { vapidDetails, TTL: options?.ttl ?? 21600, timeout: 5000 },
      );
      sent += 1;
    } catch (err: unknown) {
      failed += 1;
      const statusCode = (err as { statusCode?: number })?.statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await db
          .delete(pushSubscriptions)
          .where(eq(pushSubscriptions.id, sub.id));
      }
    }
  }

  return { sent, failed };
}
