# Xuất sổ từ vựng sang Google Sheets

## Cấu hình Google Cloud

1. Chọn dự án của RISE và bật [Google Sheets API](https://console.cloud.google.com/apis/library/sheets.googleapis.com).
2. Trong [Google Auth Platform](https://console.cloud.google.com/auth/overview), cấu hình tên ứng dụng, email hỗ trợ và đối tượng được sử dụng. Khi ứng dụng ở chế độ Testing, thêm tài khoản Google dùng để thử vào danh sách Test users.
3. Trong Data Access, khai báo quyền `https://www.googleapis.com/auth/drive.file`. [Google Sheets cho phép tạo bảng tính bằng quyền này](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/create).
4. Trong [Clients](https://console.cloud.google.com/auth/clients), tạo OAuth Client ID loại **Web application**. Thêm từng origin thực sự phục vụ frontend vào Authorized JavaScript origins. Ví dụ, dùng `https://riseielts.com` cho tên miền chính và `http://localhost:3000` khi chạy local ở cổng 3000. Không thêm đường dẫn trang sổ từ vựng.
5. Sao chép Client ID kết thúc bằng `.apps.googleusercontent.com`. Luồng này dùng [Google Identity Services trong trình duyệt](https://developers.google.com/identity/oauth2/web/guides/use-token-model). Không đưa Client Secret vào frontend, GitHub Variables hay mã nguồn.

## Bật nút xuất

- Khi chạy local, đặt `NEXT_PUBLIC_GOOGLE_CLIENT_ID` trong `frontend/.env.local` rồi khởi động lại Next.js.
- Khi triển khai bằng GitHub Actions, workflow deploy mặc định dùng Client ID công khai của RISE IELTS. Để đổi ID, tạo **Repository variable** tên `NEXT_PUBLIC_GOOGLE_CLIENT_ID` trong Settings → Secrets and variables → Actions → Variables. Build và triển khai lại image frontend. Dockerfile nhận biến này qua build argument cùng tên.
- Nếu để trống, trang chỉ hiện nút **Tải CSV**. Thay đổi biến trong container đang chạy sẽ không cập nhật mã JavaScript đã build.

## Kiểm tra bằng tài khoản thử nghiệm

1. Mở Sổ từ vựng có dữ liệu mẫu, chọn **Tạo Google Sheets**, chọn tài khoản Google và cấp quyền.
2. Chọn **Mở Google Sheets**. Đối chiếu số hàng với toàn bộ sổ từ vựng cộng một hàng tiêu đề. Kiểm tra tiếng Việt, ghi chú cá nhân và nội dung bắt đầu bằng dấu bằng.
3. Thử hủy cửa sổ cấp quyền. Trang phải cho phép tải CSV và không gửi yêu cầu tạo bảng tính.

Mỗi lần xuất tạo một tệp mới trong Drive của tài khoản đã chọn. Thao tác này không tự cập nhật những tệp đã tạo. Trình duyệt gửi dữ liệu trực tiếp đến Google Sheets. RISE không lưu mã truy cập Google vào hồ sơ hay bộ nhớ trình duyệt.
