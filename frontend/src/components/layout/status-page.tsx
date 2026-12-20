import Link from "next/link";
import { RiseLogo } from "@/components/ui/rise-logo";
import { PublicPage } from "./public-page";

export function StatusPage({ title, message }: { title: string; message: string }) {
  return (
    <PublicPage>
      <main id="main-content" className="grid min-h-[calc(100dvh-4rem)] place-items-center bg-[var(--surface-page)] px-5 py-12 text-[var(--text-primary)]">
        <div className="w-full max-w-md">
          <RiseLogo variant="main" className="mb-8 w-[160px]" />
          <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-4 leading-relaxed text-[var(--text-secondary)]">{message}</p>
          <Link href="/" className="opt2-btn mt-8">Về trang chủ</Link>
        </div>
      </main>
    </PublicPage>
  );
}
