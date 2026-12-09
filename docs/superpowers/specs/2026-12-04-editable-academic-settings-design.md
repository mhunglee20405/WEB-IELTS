# Thiết kế: Cấu hình động 4 Quy chế Học vụ Hệ thống cho Quản trị viên

- **Ngày:** 2026-12-04
- **Quy mô:** Thay đổi nhỏ (Small change — Backend `system_settings` + đồng bộ Backend services & Frontend `/admin/settings`)

## 1. Mục đích & Lý do (Intent & Why)
Cho phép Quản trị viên chủ động điều chỉnh 4 tham số quy chế học vụ cốt lõi trực tiếp trên giao diện `/admin/settings` thay vì phải sửa code và deploy lại khi thay đổi chính sách lớp học.

## 2. Mục tiêu, Ngoài phạm vi & Điều cần tránh
- **Mục tiêu (Goals):**
  1. Cho phép Admin chỉnh sửa và lưu bền vững 4 tham số vào MongoDB (`system_settings`):
     - `dailyOpenTimeHm` (Giờ mở bài tập hằng ngày, mặc định `"06:00"`, định dạng `HH:mm`) + `dailyWindowHours` (Thời lượng cửa sổ làm bài mặc định, mặc định `24` giờ, từ `1..168` giờ).
     - `passScorePercent` (Ngưỡng qua bài & mở đáp án mặc định, mặc định `70`, từ `1..100`%).
     - `maxExtensionsPerMonth` (Hạn mức tự động duyệt gia hạn / tháng / học viên, mặc định `3`, từ `0..20` lượt).
     - `overduePenaltyPoints` (Điểm phạt cộng thêm mỗi bài quá hạn, mặc định `1`, từ `0..10` điểm — đặt `0` sẽ không cộng điểm phạt mới khi quá hạn).
  2. Giữ hiển thị chỉ xem cho 2 quy tắc cố định theo cấu trúc dữ liệu: **Múi giờ chuẩn (`Asia/Ho_Chi_Minh`, GMT+7)** và **Giới hạn khóa học 1:1 (`Tối đa 1 học viên hoạt động`)**.
  3. Đồng bộ giá trị cấu hình mới vào toàn bộ luồng nghiệp vụ Backend (`ExtensionsService`, `DeadlinesService`, `DashboardService`, `AssignmentsService`, `SubmissionsService`) và Frontend (`/admin/settings`, `/teacher/assignments/new`, `/student/extensions`, `/student/dashboard`).
- **Ngoài phạm vi (Non-goals):** Không thay đổi điểm số, hạn nộp hay điểm phạt của các bài tập đã giao/chấm trước thời điểm đổi cấu hình.
- **Điều cần tránh (Anti-goals):** Không cho học viên/giảng viên ghi đè cấu hình (`PATCH /system/settings` chỉ dành cho `ADMIN`); không chấp nhận số âm hoặc giờ sai định dạng.

## 3. Phương án kỹ thuật (Approaches)
- **Phương án chọn — Bảng `system_settings` đơn bản ghi (Singleton Document) kèm bộ nhớ đệm nhẹ tại `SystemService`:**
  - `GET /api/v1/system/settings` (mọi tài khoản đã đăng nhập đều đọc được để UI Học viên/Giảng viên hiển thị đúng quy chế hiện hành) và `PATCH /api/v1/system/settings` (`@Roles(UserRole.ADMIN)` + ghi `AuditLog`).
  - Đơn giản, lưu bền vững qua mọi lần khởi động lại server, tốc độ đọc tức thì nhờ cache trong RAM được làm mới ngay khi Admin bấm Lưu.
- **Các phương án loại bỏ:** Lưu biến môi trường `.env` (phải khởi động lại server, mất khi deploy container); chỉ lưu ở `localStorage` trình duyệt (không đồng bộ xuống Backend).
