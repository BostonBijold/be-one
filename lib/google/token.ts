import { ObjectId, type Collection, type Document } from "mongodb";
import clientPromise from "@/lib/mongodb-client";
import { connectDB } from "@/lib/mongoose";
import CalendarConnection from "@/models/CalendarConnection";

// Google Calendar token access, on top of the Auth.js `accounts` collection.
// See docs/features/schedule-accuracy.md, "Part 1: Shared Google connection".
// NEVER log token values from this file — ids and booleans only.

export const CALENDAR_EVENTS_SCOPE = "https://www.googleapis.com/auth/calendar.events";
export const CALENDAR_LIST_SCOPE = "https://www.googleapis.com/auth/calendar.calendarlist.readonly";
export const CALENDAR_CONNECT_SCOPE = ["openid", "email", "profile", CALENDAR_EVENTS_SCOPE, CALENDAR_LIST_SCOPE].join(" ");

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const EXPIRY_MARGIN_SECONDS = 60;

/** The user has no Calendar-scoped Google grant (never connected, or disconnected). */
export class CalendarNotConnectedError extends Error {
  constructor() { super("Google Calendar is not connected"); this.name = "CalendarNotConnectedError"; }
}

/** Google rejected the refresh token (revoked, or the 7-day Testing-mode expiry). */
export class CalendarReconnectError extends Error {
  constructor() { super("Google Calendar needs to be reconnected"); this.name = "CalendarReconnectError"; }
}

export interface GoogleAccountDoc extends Document {
  _id: ObjectId;
  userId: ObjectId;
  provider: "google";
  providerAccountId: string;
  access_token?: string;
  refresh_token?: string;
  expires_at?: number; // seconds since epoch
  scope?: string;
}

async function accounts(): Promise<Collection<GoogleAccountDoc>> {
  const client = await clientPromise;
  return client.db().collection<GoogleAccountDoc>("accounts");
}

export function hasCalendarScope(scope?: string | null): boolean {
  if (!scope) return false;
  const granted = scope.split(/\s+/);
  return granted.includes(CALENDAR_EVENTS_SCOPE) && granted.includes(CALENDAR_LIST_SCOPE);
}

/**
 * The user's Google `accounts` doc, or null for email/password-only users.
 * If more than one Google account is linked (possible if the connect flow
 * picked a different Google account than the sign-in one), the Calendar-scoped
 * one wins.
 */
export async function getGoogleAccount(userId: string): Promise<GoogleAccountDoc | null> {
  if (!ObjectId.isValid(userId)) return null;
  const docs = await (await accounts())
    .find({ userId: new ObjectId(userId), provider: "google" })
    .toArray();
  return docs.find((d) => hasCalendarScope(d.scope)) ?? docs[0] ?? null;
}

/**
 * Called from lib/auth.ts events.signIn. Auth.js only writes tokens when it
 * first links an account, so a later Calendar-consent sign-in would otherwise
 * be thrown away. No-op unless the grant includes the Calendar scopes.
 */
export async function saveCalendarGrant(params: {
  userId: string;
  providerAccountId: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  scope?: string;
  googleEmail: string;
}): Promise<void> {
  if (!hasCalendarScope(params.scope)) return;

  const set: Record<string, unknown> = { scope: params.scope };
  if (params.accessToken) set.access_token = params.accessToken;
  if (params.expiresAt) set.expires_at = params.expiresAt;
  // Google omits refresh_token on some grants; never overwrite a good one with nothing.
  if (params.refreshToken) set.refresh_token = params.refreshToken;

  await (await accounts()).updateOne(
    { provider: "google", providerAccountId: params.providerAccountId },
    { $set: set }
  );

  await connectDB();
  await CalendarConnection.updateOne(
    { userId: params.userId },
    {
      $set: { googleEmail: params.googleEmail, needsReconnect: false, connectedAt: new Date() },
      // A Google account's primary calendar id is its email address.
      $setOnInsert: { readCalendarIds: [params.googleEmail], workCalendarId: null, lastSyncedAt: null },
    },
    { upsert: true }
  );
  console.log("[calendar] grant saved — user:", params.userId, "hasRefreshToken:", !!params.refreshToken);
}

async function markNeedsReconnect(userId: string) {
  await connectDB();
  await CalendarConnection.updateOne({ userId }, { $set: { needsReconnect: true } });
}

/** A valid Calendar access token for the user, refreshing it if needed. */
export async function getGoogleAccessToken(
  userId: string,
  opts: { forceRefresh?: boolean } = {}
): Promise<string> {
  const account = await getGoogleAccount(userId);
  if (!account || !hasCalendarScope(account.scope)) throw new CalendarNotConnectedError();

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (
    !opts.forceRefresh &&
    account.access_token &&
    account.expires_at &&
    account.expires_at > nowSeconds + EXPIRY_MARGIN_SECONDS
  ) {
    return account.access_token;
  }

  if (!account.refresh_token) {
    await markNeedsReconnect(userId);
    throw new CalendarReconnectError();
  }

  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.AUTH_GOOGLE_ID ?? "",
      client_secret: process.env.AUTH_GOOGLE_SECRET ?? "",
      grant_type: "refresh_token",
      refresh_token: account.refresh_token,
    }),
    cache: "no-store",
  });
  const body = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
  };

  if (!res.ok || !body.access_token) {
    if (body.error === "invalid_grant") {
      console.log("[calendar] refresh rejected (invalid_grant) — user:", userId);
      await markNeedsReconnect(userId);
      throw new CalendarReconnectError();
    }
    throw new Error(`Google token refresh failed (${res.status}${body.error ? `: ${body.error}` : ""})`);
  }

  const set: Record<string, unknown> = {
    access_token: body.access_token,
    expires_at: nowSeconds + (body.expires_in ?? 3600),
  };
  if (body.scope) set.scope = body.scope;
  await (await accounts()).updateOne({ _id: account._id }, { $set: set });

  return body.access_token;
}

/**
 * Revokes the grant at Google (best effort) and strips Calendar tokens from the
 * account doc. The doc itself stays, so Google sign-in keeps working.
 * Revoking a Google token revokes every scope this OAuth client holds for that
 * account, so the next Google sign-in may show the consent screen again.
 */
export async function revokeCalendarGrant(userId: string): Promise<void> {
  const account = await getGoogleAccount(userId);
  if (!account) return;

  const token = account.refresh_token ?? account.access_token;
  if (token) {
    try {
      await fetch(GOOGLE_REVOKE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token }),
        cache: "no-store",
      });
    } catch (err) {
      console.log("[calendar] revoke request failed — user:", userId, String(err));
    }
  }

  await (await accounts()).updateOne(
    { _id: account._id },
    { $unset: { access_token: "", refresh_token: "", expires_at: "", scope: "" } }
  );
}
