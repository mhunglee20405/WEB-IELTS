import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = {
  title: "Đăng nhập | RISE IELTS — Rise Beyond Limits.",
};

function LoginFallback() {
  return (
    <div
      aria-busy="true"
      className="w-full max-w-md space-y-4 border border-black bg-white p-6 sm:p-8 dark:border-white dark:bg-[#0A0A0A]"
    >
      <span className="sr-only">Đang tải biểu mẫu đăng nhập...</span>
      <div className="lms-shimmer h-8 w-48" aria-hidden={true} />
      <div className="lms-shimmer h-11 w-full" aria-hidden={true} />
      <div className="lms-shimmer h-11 w-full" aria-hidden={true} />
      <div className="lms-shimmer h-11 w-full" aria-hidden={true} />
    </div>
  );
}

export default function LoginPage() {
  return (
    <div className="grid min-h-dvh w-full bg-[#F5F5F5] lg:grid-cols-12 dark:bg-[#0A0A0A]">
      {/* Left Soft-Black (#0A0A0A) Architectural Brand & Live Product UI Frame */}
      <section
        aria-hidden="true"
        data-enter
        className="relative hidden flex-col justify-between overflow-hidden border-r border-white/12 bg-[#0A0A0A] p-10 text-white lg:col-span-7 lg:flex xl:p-14"
      >
        {/* Top Wordmark */}
        <div className="flex items-center justify-between border-b border-white/12 pb-6">
          <div className="flex items-center gap-3">
            <span
              className="flex h-9 w-9 items-center justify-center bg-[#CCFF00] text-[#0A0A0A]"
              style={{ clipPath: "polygon(0 0, 100% 0, 86% 100%, 0% 100%)" }}
            >
              <span className="rise-emblem text-lg font-bold">R</span>
            </span>
            <span className="text-base font-bold tracking-tight uppercase">RISE IELTS</span>
          </div>
          <span className="text-xs font-semibold tracking-[0.15em] text-[#A3A3A3] uppercase">
            RISE BEYOND LIMITS.
          </span>
        </div>

        {/* Center Manifesto + Real CBT Product UI Frame */}
        <div className="my-auto space-y-8 py-8">
          <div className="space-y-4">
            <p className="text-xs font-semibold tracking-[0.15em] text-[#CCFF00] uppercase">
              ACADEMIC CBT &amp; MOMENTUM SYSTEM
            </p>
            <h2 className="max-w-xl text-4xl leading-[1.12] font-bold tracking-tight text-white xl:text-[44px]">
              Kỷ luật mỗi ngày. Bứt phá giới hạn Band điểm.
            </h2>
            <p className="max-w-lg text-base leading-relaxed font-normal text-[#A3A3A3]">
              Môi trường luyện thi Reading &amp; Listening chuẩn phòng thi máy tính, mở khóa dịch học thuật khi đạt ngưỡng 70% và theo dõi chuỗi tiến bộ thực chất.
            </p>
          </div>

          {/* Real Product UI Frame (app-frame) */}
          <div className="max-w-xl rounded-lg border border-white/12 bg-[#141414] p-5">
            <div className="flex items-center justify-between border-b border-white/12 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="rounded-xs border border-white/20 px-2 py-0.5 text-[11px] font-semibold tracking-[0.15em] uppercase">
                  READING MOCK TEST
                </span>
                <span className="text-xs font-semibold">Passage 2 · Urban Microclimates</span>
              </div>
              <span className="rounded-xs border border-white/20 px-2.5 py-0.5 font-mono text-xs font-bold tabular-nums">
                42:18
              </span>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="rounded-md border border-white/12 bg-[#0A0A0A] p-3.5 text-white">
                <p className="text-[11px] font-semibold tracking-[0.15em] text-[#A3A3A3] uppercase">
                  BAND MILESTONE
                </p>
                <div className="mt-1 flex items-baseline gap-2">
                  <p className="text-3xl font-bold tracking-tight text-[#CCFF00] tabular-nums">7.5</p>
                  <span className="font-mono text-xs font-bold text-[#CCFF00]">+0.5</span>
                </div>
                <div className="mt-2.5 h-2 w-full bg-white/10">
                  <div className="rise-progress-diagonal h-full w-[88%] bg-[#CCFF00]" />
                </div>
                <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-[#A3A3A3]">
                  <span className="h-2 w-2 rounded-full bg-[#16A34A]" />
                  <span>Đạt 88% · Đã mở khóa Dịch học thuật</span>
                </p>
              </div>

              <div className="flex flex-col justify-between rounded-md border border-white/12 bg-[#0A0A0A] p-3.5 text-white">
                <p className="text-[11px] font-semibold tracking-[0.15em] text-[#A3A3A3] uppercase">
                  STUDY STREAK · 14 DAYS
                </p>
                <div className="my-2 grid grid-cols-7 gap-1.5">
                  {[2, 3, 1, 4, 2, 4, 4, 3, 2, 4, 3, 4, 2, 4].map((lvl, idx) => (
                    <span
                      key={idx}
                      className={
                        lvl === 4
                          ? "h-3.5 w-3.5 rounded-[2px] bg-[#CCFF00]"
                          : lvl === 3
                            ? "h-3.5 w-3.5 rounded-[2px] bg-white/75"
                            : "h-3.5 w-3.5 rounded-[2px] bg-white/25"
                      }
                    />
                  ))}
                </div>
                <p className="text-xs text-[#A3A3A3]">
                  Celebrate momentum, not perfection.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Hard Facts Bar */}
        <div className="grid grid-cols-3 gap-6 border-t border-white/12 pt-6 text-xs">
          <div>
            <p className="font-semibold tracking-[0.15em] text-white uppercase">06:00 AM</p>
            <p className="mt-1 text-[#A3A3A3]">Chu kỳ kỷ luật hằng ngày</p>
          </div>
          <div>
            <p className="font-semibold tracking-[0.15em] text-white uppercase">&ge; 70% TARGET</p>
            <p className="mt-1 text-[#A3A3A3]">Mở khóa Đáp án &amp; Bài dịch</p>
          </div>
          <div>
            <p className="font-semibold tracking-[0.15em] text-white uppercase">INTER 68CH</p>
            <p className="mt-1 text-[#A3A3A3]">Tối ưu đọc lướt chống mỏi mắt</p>
          </div>
        </div>
      </section>

      {/* Right High-Contrast Login Column */}
      <main
        id="main-content"
        className="flex w-full flex-col items-center justify-center px-4 py-8 sm:px-8 lg:col-span-5"
      >
        <Suspense fallback={<LoginFallback />}>
          <LoginForm />
        </Suspense>
      </main>
    </div>
  );
}
