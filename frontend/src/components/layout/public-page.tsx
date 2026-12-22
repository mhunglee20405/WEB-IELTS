import Link from "next/link";
import type { ReactNode } from "react";
import { RiseLogo } from "@/components/ui/rise-logo";
import { Footer } from "./footer";

export function PublicPage({ children, dark = false }: { children: ReactNode; dark?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col print:min-h-0">
      <header className={`sticky top-0 z-30 flex h-16 items-center px-4 sm:px-8 print:hidden ${dark ? "bg-black" : "bg-[var(--surface-page)]"}`}>
        <Link href="/" aria-label="RISE IELTS" className="inline-flex min-h-11 items-center">
          <RiseLogo tone={dark ? "white" : "auto"} decorative />
        </Link>
      </header>
      <div className="flex min-h-[calc(100dvh-4rem)] flex-1 flex-col">
        {children}
      </div>
      <Footer />
    </div>
  );
}
