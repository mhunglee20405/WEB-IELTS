"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { ArrowRight } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { getDefaultHomeForUser } from "@/lib/auth/roles";

export default function HomePage() {
  const { status, user } = useAuth();
  const router = useRouter();

  const targetHref =
    status === "authenticated" && user ? getDefaultHomeForUser(user.roles) : "/login";

  useEffect(() => {
    if (status === "authenticated" && user) {
      router.replace(getDefaultHomeForUser(user.roles));
    } else if (status === "unauthenticated") {
      router.replace("/login");
    }
  }, [status, user, router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0A0A0A] px-4 text-white">
      <main
        id="main-content"
        data-enter
        className="w-full max-w-md rounded-lg border border-white/12 bg-[#141414] p-8 text-left"
      >
        <div className="flex items-center gap-3">
          <span
            aria-hidden={true}
            className="flex h-10 w-10 items-center justify-center bg-[#CCFF00] text-[#0A0A0A]"
            style={{ clipPath: "polygon(0 0, 100% 0, 86% 100%, 0% 100%)" }}
          >
            <span className="rise-emblem text-xl font-bold">R</span>
          </span>
          <div>
            <p className="text-[11px] font-semibold tracking-[0.15em] text-[#A3A3A3] uppercase">
              RISE BEYOND LIMITS.
            </p>
            <h1 className="text-xl font-bold tracking-tight text-white uppercase">
              RISE IELTS
            </h1>
          </div>
        </div>

        <p className="mt-6 text-sm leading-relaxed text-[#A3A3A3]">
          {status === "loading"
            ? "Đang kiểm tra phiên đăng nhập..."
            : "Đang chuyển hướng đến cổng học thuật của bạn..."}
        </p>

        <div className="mt-4 h-1.5 w-full bg-white/10" aria-hidden="true">
          <div className="rise-progress-diagonal h-full w-2/3 bg-[#CCFF00]" />
        </div>

        <div className="mt-7">
          <Link
            href={targetHref}
            className="rise-btn-diagonal inline-flex min-h-11 items-center gap-2 border border-white bg-white px-5 py-2.5 text-xs font-bold tracking-[0.12em] text-[#0A0A0A] uppercase hover:bg-[#E5E5E5]"
          >
            <span>{user ? "Vào không gian làm việc" : "Đến trang đăng nhập"}</span>
            <ArrowRight className="h-4 w-4" aria-hidden={true} />
          </Link>
        </div>
      </main>
    </div>
  );
}
