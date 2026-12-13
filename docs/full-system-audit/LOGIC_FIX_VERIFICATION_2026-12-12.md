# Kiểm tra sau khi sửa ngày 12/12/2026

Các số mục đối chiếu với [báo cáo 12 lỗi](./LOGIC_RETEST_AFTER_9_FIXES_2026-12-12.md). Kiểm tra trên máy cục bộ với cơ sở dữ liệu thử riêng. Chưa triển khai hay chỉnh sửa dữ liệu thật.

| Mục | Hành vi sau khi sửa | Kiểm thử liên quan |
| --- | --- | --- |
| 1, 2 | Quét quá hạn chấm đáp án CBT đã lưu trước khi xét phạt. Khi đổi hạn, phiên đang làm vẫn tính thời lượng từ lúc bắt đầu. | [Vòng đời bài tập](../../Backend/test/assignment-lifecycle.e2e-spec.ts) |
| 3, 12 | Hai đường dẫn nộp bài dùng chung khóa theo từng bài của học viên. Gửi lại cùng khóa và cùng đáp án nhận cùng mã lần nộp. Đổi đáp án với khóa cũ trả 409. Lần làm lại thấp điểm vẫn giữ quyền đã mở. | [Nộp đồng thời qua hai API](../../Backend/test/phase5.e2e-spec.ts) |
| 4 | Xét đạt trước khi làm tròn. Với 2/3 điểm và ngưỡng 66,67%, giao diện báo chưa đạt và các API vẫn khóa đáp án. | [Chấm điểm](../../Backend/test/assignment-lifecycle.e2e-spec.ts), [thẻ bài tập](../../frontend/src/components/student/student-portal.test.tsx) |
| 5, 6 | Rời lớp kết thúc lượt đang mở và miễn các bài chưa đạt. Khi ghi danh lại trong hạn, học viên giữ điểm và số lượt đã nộp. | [Ghi danh](../../Backend/test/assignment-lifecycle.e2e-spec.ts) |
| 7, 9, 10 | Ẩn bản nháp, bài được miễn và lớp đã rời khỏi tổng quan. Bỏ hạn đã qua khỏi danh sách sắp tới. Chặn xin gia hạn cho bài đã thu hồi hoặc hết lượt trước khi trừ hạn mức. | [Tổng quan](../../Backend/src/modules/dashboard/dashboard.service.spec.ts), [gia hạn](../../Backend/test/assignment-lifecycle.e2e-spec.ts) |
| 8, 11 | Chặn giao mới bài hết hạn. Lưu riêng hạn đã duyệt để không mất mốc này khi đổi hạn chung. | [Đổi hạn và giao bổ sung](../../Backend/test/assignment-lifecycle.e2e-spec.ts) |
| CBT không giới hạn | Phiên tự luyện không giới hạn trả `expiresAt = null`. Bài được giao vẫn có hạn nộp. Phiên cũ đang làm có mốc 24 giờ giả được cập nhật khi truy cập lại nếu cấu hình xác nhận thời lượng bằng 0. | [CBT](../../Backend/test/assignment-lifecycle.e2e-spec.ts), [hợp đồng API](../../frontend/src/lib/api/exam-v2-contracts.test.ts) |
| Xóa buổi học | Ẩn khỏi lịch, giữ nội dung, người xóa và thời điểm xóa. Buổi đã hoàn thành giữ trạng thái hoàn thành. | [Kiểm tra trên MongoDB](../../Backend/test/phase3-real-mongo.e2e-spec.ts) |

## Hai quy tắc áp dụng cho tình huống chưa chốt

- Hạn thực tế là mốc muộn hơn giữa hạn chung và hạn riêng đã duyệt.
- Khi chuyển hạn chung đã qua sang tương lai, giao bổ sung cho học viên đang ghi danh chưa nhận bài. Giữ nguyên lịch sử của người đã nhận bài.

## Kết quả

Backend đạt 550/550 kiểm thử đơn vị và 174/174 kiểm thử tích hợp. Quy trình API 17 bước hoàn thành. Frontend đạt 258/258 kiểm thử Vitest và 4/4 kiểm thử Playwright trên Edge với API mô phỏng, dùng giới hạn mặc định. Cả hai phần đều qua kiểm tra kiểu, lint và build. Bản build frontend cuối dùng chế độ live.

Jest ghi nhận cảnh báo vượt ngưỡng bộ nhớ khi chạy bộ tích hợp. Trên tiến trình chạy riêng từ bản build, cả ba kiểm tra `live`, `ready` và `memory` trả HTTP 200. Chưa kiểm tra tải dài hạn. Đợt sửa không chấm lại điểm cũ hay hoàn các khoản phạt đã ghi trước đó trên hệ thống thật.
