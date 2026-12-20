import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "@/components/auth/login-form";
import { MonogramLoginStage } from "@/components/auth/monogram-login-stage";

export const metadata: Metadata = {
  title: "Đăng nhập | RISE IELTS — Rise Beyond Limits.",
};

function LoginFallback() {
  return (
    <div aria-busy="true" className="w-full space-y-5 rounded-none">
      <span className="sr-only">Đang tải biểu mẫu đăng nhập...</span>
      <div className="lms-shimmer h-2 w-10 rounded-none" aria-hidden={true} />
      <div className="lms-shimmer h-10 w-48 rounded-none" aria-hidden={true} />
      <div className="lms-shimmer h-14 w-full rounded-none" aria-hidden={true} />
      <div className="lms-shimmer h-14 w-full rounded-none" aria-hidden={true} />
      <div className="lms-shimmer h-14 w-full rounded-none" aria-hidden={true} />
    </div>
  );
}

export default function LoginPage() {
  return (
    <MonogramLoginStage>
      <Suspense fallback={<LoginFallback />}>
        <LoginForm />
      </Suspense>
    </MonogramLoginStage>
  );
}
