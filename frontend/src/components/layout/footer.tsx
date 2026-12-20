import { RiseLogo } from "@/components/ui/rise-logo";
import { cn } from "@/lib/utils/cn";

export interface FooterProps {
  className?: string;
}

export function Footer({ className }: FooterProps) {
  return (
    <footer
      role="contentinfo"
      className={cn(
        "mt-auto shrink-0 bg-black px-4 py-6 text-xs text-[#C9C7D1] md:px-8 print:hidden",
        className,
      )}
    >
      <RiseLogo variant="main" tone="white" className="mb-4" />
      <div className="flex flex-col justify-between gap-4 sm:flex-row">
        <p className="font-medium">
          © 2026 RISE IELTS — Rise Beyond Limits. All rights reserved.
        </p>
        <ul className="flex flex-wrap items-center gap-5 sm:justify-end">
          <li>
            <a
              href="#user-guide"
              className="rise-link font-medium hover:text-white"
            >
              Hướng dẫn sử dụng
            </a>
          </li>
          <li>
            <a
              href="#support"
              className="rise-link font-medium hover:text-white"
            >
              Hỗ trợ kỹ thuật
            </a>
          </li>
          <li>
            <a
              href="#terms"
              className="rise-link font-medium hover:text-white"
            >
              Điều khoản dịch vụ
            </a>
          </li>
        </ul>
      </div>
      <p id="user-guide" className="mt-4 hidden max-w-prose leading-5 target:block">
        Đăng nhập bằng tài khoản được cấp. Mở menu điều hướng để chọn lớp học, bài tập hoặc xem thông báo.
      </p>
      <p id="support" className="mt-4 hidden max-w-prose leading-5 target:block">
        Khi cần hỗ trợ, hãy gửi tên trang và mô tả lỗi cho quản trị viên RISE IELTS. Đừng gửi mật khẩu hoặc mã xác thực.
      </p>
      <p id="terms" className="mt-4 hidden max-w-prose leading-5 target:block">
        Vui lòng liên hệ RISE IELTS để nhận điều khoản áp dụng cho khóa học của bạn.
      </p>
    </footer>
  );
}
