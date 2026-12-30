"use client";

import { useEffect, useState } from "react";
import { signOut } from "next-auth/react";
import { Capacitor } from "@capacitor/core";
import Link from "next/link";
import { Copy, Check, Briefcase, ChevronRight } from "lucide-react";
import Header from "@/components/Header";
import { ApiKeyBridge } from "@/lib/native/api-key-bridge";
import ChangePasswordForm from "@/components/ChangePasswordForm";
import DeleteAccountForm from "@/components/DeleteAccountForm";
import GoogleCalendarCard from "@/components/GoogleCalendarCard";

interface Props {
  name: string;
  email: string;
  today: string;
  skipAuth: boolean;
  hasPassword: boolean;
  canUseWork: boolean;
}

export default function ProfileView({ name, email, today, skipAuth, hasPassword, canUseWork }: Props) {
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch("/api/user/api-key")
      .then((r) => r.json())
      .then((data: { apiKey?: string }) => {
        setApiKey(data.apiKey ?? null);
        if (data.apiKey && Capacitor.isNativePlatform()) {
          ApiKeyBridge.setApiKey({ apiKey: data.apiKey }).catch(() => {});
        }
      })
      .catch(() => {});
  }, []);

  const handleCopy = async () => {
    if (!apiKey) return;
    try {
      await navigator.clipboard.writeText(apiKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard unavailable — key is still selectable by hand */ }
  };

  return (
    <div className="min-h-dvh bg-bg">
      <div className="mx-auto max-w-mobile px-4 pb-28">
        <Header userName={name} today={today} skipAuth={skipAuth} />

        <div className="mt-4 space-y-4">
          {/* Identity card */}
          <div className="bg-card rounded-card border border-border p-5">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-full bg-olive/20 flex items-center justify-center flex-shrink-0">
                <span className="font-mono text-olive text-xl font-bold">
                  {name[0]?.toUpperCase()}
                </span>
              </div>
              <div className="min-w-0">
                <p className="font-heading text-lg text-text truncate">{name}</p>
                <p className="font-body text-dim text-xs mt-0.5 truncate">{email}</p>
              </div>
            </div>
          </div>

          {/* Work tracker — only shown to users /work admits (see lib/work/guard.ts) */}
          {canUseWork && (
            <Link
              href="/work"
              className="flex items-center gap-4 bg-card rounded-card border border-border p-5 hover:bg-card-hover transition-colors min-h-[44px]"
            >
              <Briefcase size={20} className="text-olive flex-shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="font-body text-sm text-text">Work Tracker</p>
                <p className="font-body text-xs text-muted mt-0.5">Time your work sessions by category</p>
              </div>
              <ChevronRight size={18} className="text-muted flex-shrink-0" />
            </Link>
          )}

          {/* Google Calendar — renders nothing for non-Google accounts */}
          {!skipAuth && <GoogleCalendarCard canUseWork={canUseWork} />}

          {/* Change password — only for accounts with a password set */}
          {hasPassword && (
            <div className="bg-card rounded-card border border-border p-5">
              <p className="t-label mb-3">
                Change Password
              </p>
              <ChangePasswordForm />
            </div>
          )}

          {/* External API key */}
          <div className="bg-card rounded-card border border-border p-5">
            <p className="t-label mb-2">
              External API Key
            </p>
            <p className="font-body text-xs text-muted mb-3">
              Paste into an iPhone Shortcut (e.g. fired from an NFC tag) to start a habit or task timer from outside the app.
            </p>
            {apiKey ? (
              <div className="flex items-center gap-2 bg-bg border border-border rounded-card px-3 py-2.5">
                <span className="font-mono text-[13px] text-text break-all select-all flex-1">
                  {apiKey}
                </span>
                <button
                  onClick={handleCopy}
                  aria-label="Copy API key"
                  className="flex-shrink-0 w-8 h-8 flex items-center justify-center rounded-full text-dim hover:text-olive transition-colors"
                >
                  {copied ? <Check size={16} className="text-olive" /> : <Copy size={16} />}
                </button>
              </div>
            ) : (
              <p className="font-body text-xs text-dim">Loading…</p>
            )}
          </div>

          {/* Sign out */}
          {!skipAuth && (
            <button
              onClick={() => signOut({ callbackUrl: "/login" })}
              className="w-full py-4 rounded-card border border-burgundy/30 text-burgundy-light font-body text-sm hover:bg-burgundy/10 transition-colors min-h-[48px]"
            >
              Sign out
            </button>
          )}

          {!skipAuth && <DeleteAccountForm hasPassword={hasPassword} />}

          {skipAuth && (
            <div className="px-4 py-3 rounded-card bg-tobacco/10 border border-tobacco/20">
              <p className="font-body text-tobacco text-xs">
                Dev mode — auth is bypassed (SKIP_AUTH=true)
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
