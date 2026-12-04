# Thiết kế: Hệ thống tự động duyệt gia hạn bài tập (3 lượt/tháng) & Thông báo Giảng viên

- **Ngày:** 2026-12-04
- **Quy mô:** Thay đổi nhỏ (Small change — Backend `extensions`/`dashboard` + Frontend Student/Teacher UI)

## 1. Mục đích & Lý do (Intent & Why)
Loại bỏ thao tác duyệt gia hạn thủ công để giảng viên không mất thời gian xử lý từng đơn lẻ. Học viên tự quản lý quyền lợi gia hạn trong hạn mức **3 lượt / tháng dương lịch (`Asia/Ho_Chi_Minh`)**: còn lượt thì hệ thống tự duyệt ngay khi bấm gửi, hết 3 lượt thì khóa không cho xin thêm đến đầu tháng sau; giảng viên chỉ nhận thông báo để nắm tình hình.

## 2. Mục tiêu, Ngoài phạm vi & Điều cần tránh
- **Mục tiêu (Goals):**
  1. Khi học viên gửi yêu cầu gia hạn hợp lệ và số lượt đã dùng trong tháng `< 3`, hệ thống lưu ngay trạng thái `approved`, cập nhật `grantedDeadlineAt = requestedDeadlineAt`, dời `StudentAssignment.effectiveDeadlineAt`, chuyển trạng thái bài từ `overdue` (nếu có) về trạng thái làm bài và tự hoàn tác điểm phạt quá hạn đang hiệu lực của bài đó.
  2. Khi học viên đã dùng đủ `3/3` lượt trong tháng (hoặc ngày xin mới không sau hạn hiện tại / bài đã `passed`), chặn ngay từ UI lẫn API (`400 Bad Request`).
  3. Gửi thông báo in-app cho giảng viên phụ trách khóa học (`course.teacherId`) kèm tên học viên, tên bài tập, hạn mới, số lượt đã dùng trong tháng (`X/3`) và lý do học viên nêu.
  4. Bật **Chuông thông báo (kèm badge chưa đọc)** trên Header cổng Giảng viên dẫn tới `/teacher/notifications`; ẩn mục *"Duyệt gia hạn"* khỏi menu bên trái của Giảng viên.
- **Ngoài phạm vi (Non-goals):** Không thay đổi quy tắc tính tháng theo múi giờ `Asia/Ho_Chi_Minh`; không xóa dữ liệu lịch sử gia hạn cũ trong DB.
- **Điều cần tránh (Anti-goals):** Không tạo thêm bất kỳ đơn `pending` mới nào bắt giảng viên phải bấm Duyệt/Từ chối; không để race condition cho phép bấm nhanh vượt quá 3 lượt/tháng.

## 3. Ràng buộc kỹ thuật (Constraints)
- Duy trì khóa ghi cấp tài liệu trên `StudentProfile` bên trong MongoDB transaction (`ExtensionsService.create`) để tuần tự hóa kiểm tra hạn mức 3 lượt/tháng và cập nhật `StudentAssignment` + `PenaltyTransaction` nguyên tử.
- Đồng bộ cả Live API (`Backend`) và Mock API (`frontend/src/lib/api/mocks/router.ts`) để hệ thống chạy nhất quán ở cả hai chế độ.

## 4. Phương án đã cân nhắc (Approaches)
- **Cách 1 — Tinh gọn tối đa (Đã chọn):** Ẩn mục *"Duyệt gia hạn"* khỏi sidebar Giảng viên; bật Chuông thông báo trên Header Giảng viên dẫn tới `/teacher/notifications` (có link bấm xem chi tiết bài giao / lịch sử gia hạn chỉ xem tại `/teacher/extensions`). Gọn menu, đúng nhu cầu chỉ nhận thông báo.
- **Cách 2 — Giữ mục "Lịch sử gia hạn" trên sidebar Giảng viên:** Dư một mục menu thường trực cho tác vụ chỉ mang tính tra cứu thụ động.

## 5. Chi tiết thiết kế & Quyết định triển khai (Design & Builder Calls)
- **Backend (`ExtensionsService.create`):**
  - Kiểm tra quyền học viên, bài tập chưa `passed`, `requestedDeadlineAt > effectiveDeadlineAt` và ở tương lai.
  - Trong transaction: khóa `StudentProfile`, đếm số đơn gia hạn của học viên trong tháng hiện tại (`startOfMonth..endOfMonth` GMT+7, không tính đơn `cancelled` cũ nếu có hoặc đếm các lượt gia hạn đã tạo). Nếu `usedCount >= 3` → ném `BadRequestException`.
  - Tạo `ExtensionRequest` với `status = APPROVED`, `grantedDeadlineAt = requestedDate`, `reviewedAt = now`, `reviewNote = "Hệ thống tự động duyệt (${usedCount + 1}/3 lượt trong tháng)"`.
  - Cập nhật `StudentAssignment.effectiveDeadlineAt = requestedDate` (lưu `originalDeadlineAt` nếu chưa có), gỡ trạng thái `OVERDUE` và hoàn tác mọi `PenaltyTransaction` quá hạn chưa hoàn tác của `studentAssignmentId` đó.
  - Sau transaction: tạo thông báo gửi `course.teacherId` (loại `extension_auto_approved` / `extension_reviewed`, `targetUrl` trỏ tới kết quả bài giao hoặc lịch sử gia hạn) và ghi `AuditLog` (`EXTENSION_AUTO_APPROVED`).
- **Frontend Học viên (`/student/extensions`):**
  - Đổi thông điệp hướng dẫn & thông báo thành công: xác nhận **hệ thống đã tự động duyệt và cập nhật hạn nộp mới ngay lập tức**, hiển thị số lượt còn lại; khóa hoàn toàn biểu mẫu & nút gửi khi đã dùng `3/3` lượt trong tháng.
- **Frontend Giảng viên:**
  - `roles.ts` & `portal-shell.tsx` & `teacher/layout.tsx`: bỏ `/teacher/extensions` khỏi `PORTAL_NAV_ITEMS.teacher`, thêm truy vấn đếm thông báo chưa đọc cho Giảng viên và gắn `notificationsHref="/teacher/notifications"` trên Header.
  - Tạo trang `/teacher/notifications/page.tsx` hiển thị danh sách thông báo của giảng viên (lọc Tất cả / Chưa đọc / Đã đọc, đánh dấu đã đọc, nút xem chi tiết).
  - Cập nhật `/teacher/dashboard/page.tsx`: thay thẻ *"Gia hạn chờ duyệt"* bằng thẻ *"Thông báo chưa đọc"* dẫn tới `/teacher/notifications`.
  - Cập nhật `/teacher/extensions/page.tsx` thành trang *"Lịch sử học viên gia hạn"* (chỉ xem, không còn nút Phê duyệt / Từ chối) phòng trường hợp giảng viên mở từ link trực tiếp.
