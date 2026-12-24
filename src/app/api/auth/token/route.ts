import { NextResponse } from "next/server";
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { bookmarks, interests, rawArticles, sessions, userPreferences, users } from "@/db/schema";
import {
  ensureBootstrapOwner,
  seedDemoBriefingIfEmpty,
  seedUserDefaults,
} from "@/db/seed";
import { apiRoute } from "@/lib/api/route";
import { createUserSession } from "@/lib/auth/session";
import { generateSyncToken, hashSyncToken } from "@/lib/auth/token";
import { checkRateLimitPersistent } from "@/lib/security/rate-limit";
import { getClientIp } from "@/lib/security/client-ip";
import { slugify } from "@/lib/utils";

const CreateTokenSchema = z.object({
  name: z.string().min(1).max(60).optional(),
  preferredLanguage: z.enum(["all", "de", "en"]).optional(),
  selectedTopics: z
    .array(
      z.object({
        slug: z.string().min(1).max(80),
        name: z.string().min(1).max(80),
        priority: z.number().int().min(1).max(10).default(8),
      }),
    )
    .max(30)
    .optional(),
  localBookmarkRawIds: z.array(z.number().int().positive()).max(50).optional(),
});

export async function POST(request: Request) {
  await ensureBootstrapOwner();
  const ip = getClientIp(request);
  const rl = await checkRateLimitPersistent(`token-create:${ip}`, 15, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Zu viele Anfragen. Bitte kurz warten." },
      { status: 429 },
    );
  }

  const body = await request.json().catch(() => ({}));
  const parsed = CreateTokenSchema.safeParse(body);
  const name = parsed.success && parsed.data.name ? parsed.data.name.trim() : "Leser";

  const token = generateSyncToken();
  const tokenHash = hashSyncToken(token);

  const [user] = await db
    .insert(users)
    .values({
      email: null,
      tokenHash,
      name,
      passwordHash: "",
      role: "member",
    })
    .returning({
      id: users.id,
      name: users.name,
      role: users.role,
    });

  await seedUserDefaults(user.id);

  // Persist visitor language preference if already chosen locally
  if (parsed.success && parsed.data.preferredLanguage) {
    await db
      .update(userPreferences)
      .set({
        preferredLanguage: parsed.data.preferredLanguage,
        updatedAt: new Date(),
      })
      .where(eq(userPreferences.userId, user.id));
  }

  // Migrate locally bookmarked live articles into the new Sync-Token account.
  // Local ids can point at raw articles the cleanup has since deleted; inserting
  // those would break the foreign key and fail the whole account creation.
  if (
    parsed.success &&
    parsed.data.localBookmarkRawIds &&
    parsed.data.localBookmarkRawIds.length > 0
  ) {
    const existingRaw = await db
      .select({ id: rawArticles.id })
      .from(rawArticles)
      .where(inArray(rawArticles.id, [...new Set(parsed.data.localBookmarkRawIds)]));
    if (existingRaw.length > 0) {
      await db
        .insert(bookmarks)
        .values(existingRaw.map(({ id }) => ({ userId: user.id, rawArticleId: id })))
        .onConflictDoNothing();
    }
  }

  // If visitor already picked topics locally, apply them immediately
  if (parsed.success && parsed.data.selectedTopics && parsed.data.selectedTopics.length > 0) {
    const selectedSlugs = new Set(parsed.data.selectedTopics.map((t) => t.slug));
    const existing = await db
      .select()
      .from(interests)
      .where(eq(interests.userId, user.id));

    // Two bulk updates instead of one query per interest: each query is a
    // subrequest on Workers.
    const toEnable = existing.filter((i) => !i.enabled && selectedSlugs.has(i.slug)).map((i) => i.id);
    const toDisable = existing.filter((i) => i.enabled && !selectedSlugs.has(i.slug)).map((i) => i.id);
    await Promise.all([
      toEnable.length > 0
        ? db.update(interests).set({ enabled: true }).where(inArray(interests.id, toEnable))
        : null,
      toDisable.length > 0
        ? db.update(interests).set({ enabled: false }).where(inArray(interests.id, toDisable))
        : null,
    ]);

    const existingSlugs = new Set(existing.map((e) => e.slug));
    let sortIdx = existing.length;
    const toInsert: Array<{
      userId: number;
      slug: string;
      name: string;
      priority: number;
      sortOrder: number;
      enabled: boolean;
    }> = [];
    for (const custom of parsed.data.selectedTopics) {
      const slug = (custom.slug || slugify(custom.name)).trim();
      if (slug && !existingSlugs.has(slug)) {
        existingSlugs.add(slug);
        toInsert.push({
          userId: user.id,
          slug,
          name: custom.name,
          priority: custom.priority,
          sortOrder: sortIdx++,
          enabled: true,
        });
      }
    }
    if (toInsert.length > 0) {
      await db.insert(interests).values(toInsert).onConflictDoNothing();
    }
  }

  await seedDemoBriefingIfEmpty(user.id);
  await createUserSession(user.id);

  return NextResponse.json({ token, user }, { status: 201 });
}

export const PATCH = apiRoute(
  { rateLimit: { bucket: "token-rotate", limit: 5 } },
  async ({ user }) => {
    const token = generateSyncToken();
    const tokenHash = hashSyncToken(token);

    await db
      .update(users)
      .set({ tokenHash, updatedAt: new Date() })
      .where(eq(users.id, user.id));

    // Revoke all existing sessions and issue a fresh session for the current device
    await db.delete(sessions).where(eq(sessions.userId, user.id));
    await createUserSession(user.id);

    return NextResponse.json({ token });
  },
);
