"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import QuoteScreen from "@/components/QuoteScreen";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

interface Props {
  userName: string;
  today: string;
  skipAuth?: boolean;
}

export default function Header({ userName, today, skipAuth }: Props) {
  const date = new Date(today + "T12:00:00");
  const dayName = DAYS[date.getDay()];
  const monthName = MONTHS[date.getMonth()];
  const dayNum = date.getDate();
  // The on-demand quote lives here now — the center nav button became the
  // Schedule home (docs/features/schedule.md). The loading-screen quote is
  // unchanged (app/(app)/layout.tsx).
  const [quoteOpen, setQuoteOpen] = useState(false);

  return (
    <>
    {quoteOpen && <QuoteScreen mode="on-demand" onDismiss={() => setQuoteOpen(false)} />}
    <header className="fixed top-0 left-0 right-0 z-30 bg-bg border-b border-border" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
      <div className="mx-auto max-w-mobile px-4 h-16 grid grid-cols-[44px_1fr_44px] items-center">

        {/* Logo — tap for a quote */}
        <button
          type="button"
          onClick={() => setQuoteOpen(true)}
          aria-label="Show a quote"
          className="flex items-center justify-start w-11 h-11 -ml-1 pl-1"
        >
          <Image
            src="/logo.png"
            alt="A Good Man"
            width={38}
            height={38}
            style={{ filter: "invert(1)", opacity: 0.9 }}
            priority
          />
        </button>

        {/* Title */}
        <div className="text-center">
          <h1 className="font-heading text-xl tracking-wide text-text leading-tight">
            Be One
          </h1>
          <p className="t-label mt-0.5">
            {dayName}, {monthName} {dayNum}
          </p>
        </div>

        {/* User avatar */}
        <div className="flex items-center justify-end">
          {skipAuth ? (
            <div
              className="w-8 h-8 rounded-full border border-dashed border-border-light flex items-center justify-center bg-card"
              title="Dev mode"
            >
              <span className="text-dim text-xs font-mono">D</span>
            </div>
          ) : (
            <Link
              href="/profile"
              className="relative w-8 h-8 rounded-full overflow-hidden border border-border-light flex items-center justify-center bg-card hover:border-muted transition-colors"
              title="Profile"
            >
              <span className="text-muted text-xs font-mono">{userName[0]?.toUpperCase()}</span>
            </Link>
          )}
        </div>

      </div>
    </header>
    </>
  );
}
