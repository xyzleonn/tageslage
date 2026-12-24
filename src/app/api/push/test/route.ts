import { NextResponse } from "next/server";
import { z } from "zod";
import { apiRoute, jsonError } from "@/lib/api/route";
import { isBrowserPushEndpoint } from "@/lib/push/endpoint";
import { isWebPushConfigured, sendPushToUser } from "@/lib/push/webpush";

const TestPush = z.object({ endpoint: z.string().max(2048) });

export const POST = apiRoute(
  { rateLimit: { bucket: "push-test", limit: 3 } },
  async ({ request, user }) => {
    const input = TestPush.safeParse(await request.json().catch(() => null));
    if (!input.success || !isBrowserPushEndpoint(input.data.endpoint)) {
      return jsonError("Ungültiges Push-Abonnement.", 400);
    }
    if (!isWebPushConfigured()) return jsonError("Web Push ist nicht konfiguriert.", 503);

    const result = await sendPushToUser(user.id, {
      title: "tageslage. Testbenachrichtigung",
      body: "Web Push funktioniert auf diesem Gerät.",
      url: "/einstellungen",
    }, { endpoint: input.data.endpoint, ttl: 300 });

    if (result.sent === 1) return NextResponse.json({ ok: true });
    if (result.failed) return jsonError("Der Push-Dienst hat den Test nicht angenommen.", 502);
    return jsonError("Bitte aktiviere Push zuerst auf diesem Gerät.", 404);
  },
);
