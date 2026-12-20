# RISE IELTS 4.0 — Đối chiếu báo cáo và kiểm thử sau sửa

Ngày 20/12/2026, giờ Việt Nam. Nhánh `main` ở `c8b9758` cùng các thay đổi chưa commit có sẵn và bản sửa trong lượt kiểm tra này. Đối chiếu với `full_system_test_report.md` của ngày 20/12.

**Kết luận cục bộ** — Đã xử lý cả năm nhóm P1. Các bộ kiểm thử và bản build trong bảng dưới đều qua. Chưa triển khai lên VPS. Chưa thể kết luận về cấu hình hay dịch vụ bên ngoài của production.

## Đối chiếu lỗi

| Mục | Phát hiện và xử lý | Kiểm chứng |
| --- | --- | --- |
| P1-A | Client bỏ qua thời hạn chờ khi có yêu cầu mới. Kiểm tra hạn trước khi làm mới và sau khi lấy Web Lock. Chỉ chia sẻ mốc thời gian qua localStorage, không lưu token vào đó. | 429 với hạn 30 giây bị chặn đến đúng thời điểm. Hai tab gặp hạn 90 giây chỉ gửi một lần. |
| P1-B | AuthProvider từng thay toàn bộ ứng dụng bằng thông báo. Giữ context, đưa thông báo và hai nút vào RoleGuard. LoginForm xử lý đường dẫn tiếp theo sau khi xác minh phiên. | Edge mở được /unauthorized, /setup, /login khi có cookie cũ. Đăng nhập ở tab khác khôi phục trang ban đầu. Đăng nhập lại xóa cả hai cookie khi API logout hoạt động. Lỗi mạng, 429 và 503 tự phục hồi. 401 và 403 chuyển sang đăng nhập, không lặp. |
| P1-C | Khi thiếu hồ sơ, cập nhật cũ có thể khớp 0 dòng. Cả hai giao dịch dùng upsert theo userId duy nhất, tăng penaltyRevision và đọc lại đơn miễn đúng phạm vi. Bổ sung hoàn phạt cho đơn miễn cả lớp của học viên trong ngày. | MongoDB replica set chạy đồng thời quét và duyệt cho từng mục tiêu hoặc cả khóa, kể cả thiếu hồ sơ. Duyệt sau quét cũng đưa điểm ròng về 0. |
| P1-D | Mốc joinedAt tổng hợp có thể ghi đè lịch sử cùng mili giây. Ưu tiên thứ tự lịch sử. COMPLETED giữ tư cách tính chuyên cần cho đến khi có mốc rời lớp. Dùng createdAt cho bản ghi active thiếu cả lịch sử và joinedAt. | Kiểm thử cùng mili giây theo hai thứ tự, rời rồi vào lại, hoàn thành, thiếu ngày tham gia. Đọc lean để Mongoose không tự điền joinedAt cho dữ liệu cũ. |
| P1-E | Lần đầu triển khai thất bại có thể để lại ứng dụng lỗi. Dừng năm dịch vụ ứng dụng, giữ MongoDB, Redis và volume, trả lại cấu hình cũ hoặc xóa tệp mới. Dọn tệp tạm khi thoát. Nếu có hệ thống đang chạy nhưng thiếu mốc quay lui tin cậy, dừng trước khi thay container. | Chạy đoạn Bash lấy từ workflow với tám tình huống mô phỏng. Diễn tập riêng lỗi worker với Compose thật, bảy container thử đóng vai dịch vụ, xác nhận năm dừng và hai vẫn chạy. |

## Điểm bổ sung

- Đồng bộ tiền tố heartbeat của API và worker với cấu hình Redis. Giữ cú pháp `{ EX: 130 }` theo kiểu client của BullMQ đang cài. Redis thật ghi nhận khóa theo tiền tố riêng và phiên bản, hạn dùng giảm đúng và khóa tự hết hạn.
- Chọn quy tắc tính phạt khi nguồn bài đã xuất bản từ 00:00 giờ Việt Nam. Bài xuất bản 23:55 không bị tính ngày đó. Nếu thiếu mốc xuất bản ở dữ liệu cũ, vẫn dùng trạng thái xuất bản. Bỏ qua đề thiếu parts.
- Xuất bản nháp trùng deliveryKey trả 409 và giữ nguyên nháp. Bắt buộc expectedItems trên hai phía. Giáo viên đã duyệt phần của mình nhận 409 khi bấm lại, giáo viên ngoài phạm vi nhận 403.
- Giới hạn danh sách lớp và đơn chờ ở 50 trang × 50 mục, hỗ trợ hủy truy vấn. Báo lỗi nếu vượt giới hạn hoặc gặp trang trống giữa chừng để tránh duyệt thiếu. Mock kiểm tra khóa giao bài, phạm vi giáo viên, nội dung nhóm và quyền làm bài.
- Bốn trang admin được nêu trong báo cáo đều có đúng một h1 khi tải xong. Không thay tiêu đề. Đường dẫn /teacher/exercises chuyển sang /teacher/question-bank theo thiết kế hiện có.
- Phát hiện thêm cảnh báo CSP trên Firefox từ phép thử Function của Zod. Dùng cấu hình jitless, giữ nguyên CSP. Kiểm tra lại không còn lỗi console trong các lượt duyệt đã đo.

## Kết quả lượt cuối

| Hạng mục | Kết quả |
| --- | --- |
| TypeScript và ESLint backend, frontend | Đạt, giới hạn 0 cảnh báo ESLint. Không dùng --fix. |
| Jest backend | 43 bộ, 644/644 |
| Vitest frontend | 61 tệp, 360/360 |
| Jest E2E backend | 12 bộ, 193/193 gồm phase7 và phase8, chạy --runInBand và kết thúc bình thường |
| Khởi tạo và đối soát | MongoDB 8.3.2 rs0, 30 collection, chỉ mục deliveryKey duy nhất có điều kiện. Không có khóa phạt trùng hoặc hồ sơ lệch tổng điểm trong dữ liệu thử. |
| API và nghiệp vụ | 17/17 bước từ khởi tạo quản trị viên đến đối soát MongoDB. Bốn endpoint live, ready, memory, worker trả 200 khi hệ thống ổn định. |
| Playwright và Axe | 4/4 trên bản mock. Kiểm tra riêng màn hình phục hồi trên Edge ở 320, 390, 768, 1024, 1440 px. Axe WCAG 2.1 A/AA ở 390 px không phát hiện vi phạm trên light, dark, eye. |
| Live, ba vai trò, 390 × 844 | Edge 46/46 lượt, Firefox 10/10, WebKit 10/10. Không lỗi HTTP từ 400, lỗi console hoặc tràn ngang trong mẫu. Edge gồm tạo lượt, làm và nộp CBT, xem kết quả, dịch bài đọc và mở dictation. |
| Worker, Redis 7.4 và Mailpit | Trước khi có heartbeat và sau khi dừng worker quá 130 giây, health/worker trả 503. Khởi động lại trả 200. Quét 23 bài quá hạn trong dữ liệu mẫu, các lần quét tiếp không phạt thêm. 25 thư trạng thái sent trùng 25 thư Mailpit. |
| Bản build | NestJS, Next.js standalone live và mock đều qua, mỗi bản Next.js tạo 45 trang tĩnh. Dockerfile backend và frontend Node 22 Alpine build thành công. Compose production qua config -q với tệp môi trường mẫu. |
| Workflow phát hành | Mô phỏng thành công, lần đầu, tag trống, nâng cấp thất bại, lỗi Caddy, lỗi pull, có ứng dụng chạy thiếu tag, lỗi compose up. Có thêm diễn tập dừng container thật cục bộ với kiểm tra worker giả lập thất bại. |

## Phạm vi và giới hạn

Dùng Windows, Node 24.14.1, cổng loopback, MongoDB riêng và Redis tạm. API/worker chạy từ bản build với cấu hình cục bộ. Dùng một DB cho Jest và một DB cho luồng nghiệp vụ và trình duyệt. Không sửa dữ liệu khách hàng. Không chạy các script .mjs cũ mà cấu hình Playwright loại trừ. Lượt duyệt trình duyệt thủ công bằng script bổ sung chỉ bao phủ các đường dẫn và tình huống đã nêu.

Jest có ghi nhận health/memory trả 503 khi tiến trình kiểm thử vượt ngưỡng bộ nhớ. Ca phase8 chấp nhận 200 hoặc 503, kiểm tra riêng tiến trình API trả 200. jsdom cảnh báo chưa hỗ trợ HTMLMediaElement.pause. Kịch bản nghe trên trình duyệt thật đã qua.

Chưa thực hiện phát hành qua SSH/GHCR hoặc khôi phục VPS thật. Không kiểm tra SMTP Resend hay R2 thật, thiết bị di động vật lý hoặc tải production. Lỗi SMTP 535 từng ghi trong [báo cáo trước](RETEST_PATCH_ROLLOUT_2026-12-20.md) vẫn cần xác minh tại môi trường thật. Mailpit chỉ chứng minh đường gửi thư cục bộ.

Các ca hồi quy chính nằm trong [assignment-lifecycle.e2e-spec.ts](../../Backend/test/assignment-lifecycle.e2e-spec.ts), [enrollment-window.spec.ts](../../Backend/src/common/utils/enrollment-window.spec.ts), [auth-resilience-and-profile.test.tsx](../../frontend/src/components/auth/auth-resilience-and-profile.test.tsx), [collect-pages.test.ts](../../frontend/src/lib/api/collect-pages.test.ts) và [review-contract.test.ts](../../frontend/src/lib/api/mocks/review-contract.test.ts).
