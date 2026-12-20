import type { ReactNode } from "react";
import { PublicPage } from "@/components/layout/public-page";
import { RiseLogo } from "@/components/ui/rise-logo";

export function MonogramLoginStage({ children }: { children: ReactNode }) {
  return (
    <PublicPage dark>
      <div className="opt2-stage flex min-h-[calc(100dvh-4rem)] flex-col bg-black min-[900px]:flex-row min-[900px]:pr-6 min-[900px]:pb-6">
        <aside aria-label="RISE IELTS" className="relative flex items-center justify-center overflow-hidden px-6 py-8 min-[900px]:flex-1 min-[900px]:px-12 min-[900px]:py-28">
          <RiseLogo variant="full-slogan" tone="white" className="max-w-[260px] min-[900px]:max-w-[440px]" />
          <div aria-hidden="true" className="absolute bottom-0 left-0 hidden h-16 w-1/3 -skew-x-[32deg] bg-[#5538EE] min-[900px]:block" />
        </aside>
        <main
          id="main-content"
          className="opt2-card flex flex-1 flex-col justify-center bg-[#F6F3F4] px-6 py-10 sm:px-10 min-[900px]:w-[clamp(380px,38vw,560px)] min-[900px]:flex-none min-[900px]:py-12"
        >
          <div className="mx-auto flex w-full max-w-[384px] flex-col gap-7">
            {children}
          </div>
        </main>
      </div>
    </PublicPage>
  );
}
