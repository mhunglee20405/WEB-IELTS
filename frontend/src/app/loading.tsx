import { RiseLogo } from "@/components/ui/rise-logo";

export default function Loading() {
  return (
    <main id="main-content" className="grid min-h-dvh place-items-center bg-[var(--surface-page)]">
      <div role="status">
        <RiseLogo variant="monogram" className="size-16" />
        <span className="sr-only">Đang tải trang...</span>
      </div>
    </main>
  );
}
