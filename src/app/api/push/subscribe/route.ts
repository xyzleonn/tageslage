import { NextResponse } from "next/server";
import { and, eq, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { pushSubscriptions, userPreferences } from "@/db/schema";
import { apiRoute, jsonError } from "@/lib/api/route";
import { isBrowserPushEndpoint } from "@/lib/push/endpoint";
import { isWebPushConfigured } from "@/lib/push/webpush";

const SubSchema = z.object({
  endpoint: z.string().max(2048),
  keys: z.object({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  }),
});

export const POST = apiRoute(
  { rateLimit: { bucket: "push-subscribe", limit: 20 } },
  async ({ request, user }) => {
    const body = await request.json().catch(() => null);
    const parsed = SubSchema.safeParse(body);
    if (!parsed.success) return jsonError("Ungültige Push-Daten.", 400);

    if (!isWebPushConfigured()) return jsonError("Web Push ist nicht konfiguriert.", 503);
    if (!isBrowserPushEndpoint(parsed.data.endpoint)) {
      return jsonError("Ungültiger Push-Endpunkt.", 400);
    }

    const userAgent = request.headers.get("user-agent")?.slice(0, 200) || null;
    const saved = await db
      .insert(pushSubscriptions)
      .values({
        userId: user.id,
        endpoint: parsed.data.endpoint,
        p256dh: parsed.data.keys.p256dh,
        auth: parsed.data.keys.auth,
        userAgent,
      })
      .onConflictDoUpdate({
        target: pushSubscriptions.endpoint,
        set: {
          userId: user.id,
          p256dh: parsed.data.keys.p256dh,
          auth: parsed.data.keys.auth,
          userAgent,
        },
        // An endpoint that already belongs to another account may only move when
        // the request carries the same browser keys. The auth secret never leaves
        // the browser, so knowing the endpoint URL alone is not enough to take it over.
        setWhere: or(
          eq(pushSubscriptions.userId, user.id),
          and(
            eq(pushSubscriptions.p256dh, parsed.data.keys.p256dh),
            eq(pushSubscriptions.auth, parsed.data.keys.auth),
          ),
        ),
      })
      .returning({ id: pushSubscriptions.id });

    if (saved.length === 0) {
      return jsonError("Dieser Push-Endpunkt gehört zu einem anderen Konto.", 409);
    }

    await db
      .update(userPreferences)
      .set({ pushEnabled: true, updatedAt: new Date() })
      .where(eq(userPreferences.userId, user.id));

    return NextResponse.json({ ok: true });
  },
);
