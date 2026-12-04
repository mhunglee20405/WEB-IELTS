import { cn } from "@/lib/utils/cn";

export interface FooterProps {
  className?: string;
}

export function Footer({ className }: FooterProps) {
  return (
    <footer
      role="contentinfo"
      className={cn(
        "mt-auto shrink-0 border-t border-black/10 bg-white px-4 py-4 text-xs text-[#525252] md:px-8 dark:border-white/12 dark:bg-[#0A0A0A] dark:text-[#A3A3A3]",
        className,
      )}
    >
      <div className="flex flex-col items-center justify-between gap-2 text-center sm:flex-row sm:text-left">
        <p className="font-medium">
          © 2026 RISE IELTS — Rise Beyond Limits. All rights reserved.
        </p>
        <ul className="flex flex-wrap items-center justify-center gap-5 sm:justify-end">
          <li>
            <a
              href="#user-guide"
              className="font-medium underline-offset-4 hover:text-[#0A0A0A] hover:underline dark:hover:text-white"
            >
              Hướng dẫn sử dụng
            </a>
          </li>
          <li>
            <a
              href="#support"
              className="font-medium underline-offset-4 hover:text-[#0A0A0A] hover:underline dark:hover:text-white"
            >
              Hỗ trợ kỹ thuật
            </a>
          </li>
          <li>
            <a
              href="#terms"
              className="font-medium underline-offset-4 hover:text-[#0A0A0A] hover:underline dark:hover:text-white"
            >
              Điều khoản dịch vụ
            </a>
          </li>
        </ul>
      </div>
    </footer>
  );
}
