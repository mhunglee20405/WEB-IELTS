import { cn } from "@/lib/utils/cn";

export interface FooterProps {
  className?: string;
}

export function Footer({ className }: FooterProps) {
  return (
    <footer
      role="contentinfo"
      className={cn(
        "mt-auto shrink-0 border-t border-[#E2E0E8] bg-white px-4 py-4 text-xs text-[#47454F] md:px-8 dark:border-[#2B2936] dark:bg-[#17161C] dark:text-[#C9C7D1]",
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
              className="rise-link font-medium hover:text-[#5538EE] dark:hover:text-[#A998FF]"
            >
              Hướng dẫn sử dụng
            </a>
          </li>
          <li>
            <a
              href="#support"
              className="rise-link font-medium hover:text-[#5538EE] dark:hover:text-[#A998FF]"
            >
              Hỗ trợ kỹ thuật
            </a>
          </li>
          <li>
            <a
              href="#terms"
              className="rise-link font-medium hover:text-[#5538EE] dark:hover:text-[#A998FF]"
            >
              Điều khoản dịch vụ
            </a>
          </li>
        </ul>
      </div>
    </footer>
  );
}
