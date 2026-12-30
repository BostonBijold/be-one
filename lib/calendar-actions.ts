"use server";

import { redirect } from "next/navigation";
import { auth, signIn } from "@/lib/auth";
import { CALENDAR_CONNECT_SCOPE, getGoogleAccount } from "@/lib/google/token";

/**
 * Starts the Google Calendar consent flow — an extra Google sign-in with the
 * Calendar scopes, on the account the user is already signed in with.
 * Google-sign-in accounts only. See docs/features/schedule-accuracy.md.
 */
export async function connectGoogleCalendarAction(): Promise<void> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) redirect("/login");

  // Server-side eligibility: without this, an email/password user could link
  // a Google account through the consent flow.
  if (!(await getGoogleAccount(userId))) redirect("/profile");

  await signIn(
    "google",
    { redirectTo: "/profile" },
    {
      scope: CALENDAR_CONNECT_SCOPE,
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "true",
      ...(session.user.email ? { login_hint: session.user.email } : {}),
    }
  );
}
