import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import WorkTracker from "@/components/work/WorkTracker";

export default function WorkPage() {
  return (
    <>
      {/* Way back into Be One. Fixed so it doesn't shift the tracker's vertical
          centering; WorkTracker's 3.5rem top padding clears it.
          Needed in the native app, which has no browser back button. */}
      <Link
        href="/routines"
        className="fixed left-2 top-[calc(0.5rem+env(safe-area-inset-top))] z-20 flex items-center gap-0.5 pl-1 pr-3 min-h-[44px] font-body text-sm text-muted hover:text-text transition-colors"
      >
        <ChevronLeft size={18} />
        Be One
      </Link>
      <WorkTracker />
    </>
  );
}
