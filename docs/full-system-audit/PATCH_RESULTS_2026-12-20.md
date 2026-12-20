# RISE IELTS — Kết quả vá lỗi 01–15 ngày 20/12/2026

Mốc gốc `c8b9758`. Bản vá nằm trong workspace, chưa commit, push hoặc phát hành. Tham chiếu [kế hoạch](IMPLEMENTATION_PLAN_2026-12-20.md), [13 lỗi đầu](AUDIT_PLAN_2026-12-20.md) và [2 lỗi bổ sung](RETEST_PATCH_ROLLOUT_2026-12-20.md).

## Công việc đã thực hiện

| Gói | Nội dung | Bằng chứng |
|---|---|---|
| G1 · 14 | FE giữ khóa theo nội dung và lớp khi thử lại. BE kiểm tra khóa và dấu nội dung, so sánh bản cũ, thêm chỉ mục duy nhất có điều kiện trên `deliveryKey`. | 8 lần giao đồng thời thiếu khóa chỉ tạo 1 bài. 6 lần cùng khóa tạo 1 bài. Đổi nội dung cùng khóa trả 409. Hai phần khác nhau vẫn giao được. |
| G2 · 05, 08 | Bỏ mặc định duyệt ở đường dẫn chính và tương thích. Kiểm tra quyết định, hạn hiệu lực và thời gian hiện tại trong duyệt nhóm. | Thiếu hoặc mâu thuẫn quyết định, hạn đã qua đều bị từ chối. Kiểm tra đơn vẫn chờ sau giao dịch lỗi. |
| G3 · 15 | Phân biệt lỗi tạm thời và hết phiên. Tôn trọng `Retry-After`, tối đa 3 lần tự thử lại sau lần đầu, có nút thử lại. | Vitest và Edge ở 390 px với API mô phỏng. 429 và 503 phục hồi sau lần gọi thứ hai, 401 về trang đăng nhập sau một lần gọi. |
| G4 · 01, 09, 11 | Dùng lịch sử ghi danh cho buổi học và ngày mục tiêu. Kiểm tra bài chép chính tả hoặc đoạn Reading đã công bố khi giao, cập nhật, hiển thị và quét. | Kiểm tra ngày trước khi vào học, nghỉ rồi vào lại, buổi không thuộc kỳ ghi danh, bài nháp và mã nội dung không tồn tại. |
| G5 · 02, 03, 04, 10 | Chỉ gắn nhãn khi ghi điểm. Lưu dấu chờ quét cho lượt đạt muộn. Đồng bộ quét và miễn mục tiêu trong giao dịch. Sổ điểm tra được lớp của mục tiêu và kiểm tra quyền hoàn. | Bài thường và CBT ở hai thứ tự quét, quét song song, gia hạn chung bao phủ lần đạt, mức 0, hoàn đủ 3 điểm, từ chối giáo viên ngoài lớp. |
| G6 · 06, 07 | Tải đủ trang trước khi nhóm đơn. BE xét riêng phần của giáo viên và đối chiếu danh sách đã xem cùng hạn trước khi ghi. | 50/51 mục trả 409. Xác nhận đủ 51 mục giữ lại đúng 1 mục cho giáo viên khác. Giáo viên thứ hai xử lý độc lập. |
| G7 · 12, 13 | Đồng bộ nhãn nộp muộn, giờ hạn và quyền làm lại. Tải đủ các trang khóa học, loại trùng theo mã. | Vitest xác nhận thẻ hết lượt mở chi tiết và 53 lớp đều xuất hiện. Playwright Edge kiểm tra các luồng hiện có. |
| G0, G8 · vận hành | Thêm `PAUSE_PENALTIES`, `/api/v1/health/worker`, kiểm tra worker theo phiên bản khi deploy, dự phòng cấu hình trước khi thay và quay lui khi Caddy lỗi. | API sẵn sàng trả 200, thiếu worker trả 503, có tác vụ thành công trả 200. Mô phỏng Docker trong Bash cho lỗi Caddy reload, xác nhận giữ SHA, Compose và Caddyfile cũ. |

## Kiểm thử cục bộ

- Backend đạt 641 unit test và 188 E2E trên 12 bộ với MongoDB 7 replica set và Redis 7.4 riêng. Đã chạy lại các bộ liên quan sau những chỉnh sửa cuối. Bài kiểm tra bộ nhớ có ghi nhận 503 khi tiến trình Jest vượt ngưỡng heap. Bộ kiểm thử cho phép 200 hoặc 503 ở endpoint này.
- Frontend đạt 352 Vitest và 4 Playwright trên Edge chế độ mock. TypeScript, ESLint, build NestJS, build Next.js mock và live đạt.
- Quy trình 17 bước chạy với API cục bộ, DB riêng và Mailpit. Các lượt chạy lại từng nhóm được tính một lần. [Các ca hồi quy MongoDB](../../Backend/test/assignment-lifecycle.e2e-spec.ts) và [kiểm thử phiên](../../frontend/src/components/auth/auth-resilience-and-profile.test.tsx) nằm trong mã nguồn.

## Lưu ý triển khai

1. Giả định học viên vào lớp giữa ngày chỉ chịu phạt mục tiêu từ ngày ghi danh trọn vẹn đầu tiên theo giờ Việt Nam. Điểm danh xét lúc buổi học bắt đầu. Thiếu lịch sử xác định thời gian tham gia thì bỏ qua khi tính.
2. Xác minh chỉ mục duy nhất `deliveryKey` trên MongoDB đích. Duyệt nhóm giờ cần `expectedItems` từ danh sách mới. Cập nhật đồng bộ API, worker và FE, tải lại tab cũ trước khi duyệt.
3. Biến `PAUSE_PENALTIES=true` tạm ngừng xử lý quá hạn cả ở tuyến thủ công và worker, kể cả tự chấm bài qua bộ quét. Tác vụ dọn thư chờ vẫn chạy. Mặc định là false. Cần tạo lại API và worker khi đổi biến. Khi mở lại, kiểm tra xử lý tồn và giới hạn quét lùi mục tiêu 7 ngày.
4. Endpoint worker kiểm tra lần chạy thành công trong 130 giây cùng phiên bản. Readiness API vẫn đo MongoDB và Redis riêng. GitHub Environment `production` cần cấu hình người duyệt nếu muốn bắt buộc phê duyệt. Chưa thử SSH hay quay lui trên VPS. Bản phát hành đầu tiên cần kiểm tra có phiên bản cũ để quay lại.
5. Chưa kiểm chứng SMTP tại VPS. Cấu hình cục bộ từng trả 535. Chưa kiểm tra vòng đời R2 bằng quyền quản trị, tải trên staging, thiết bị di động thật hoặc giám sát 24 giờ. G9 còn chờ đối soát có phê duyệt. Bản vá không tự thay đổi điểm hoặc xóa các lần giao cũ trên production.
