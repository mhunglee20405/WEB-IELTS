# Kiểm thử lại nghiệp vụ RISE IELTS ngày 12/12/2026

Phiên bản kiểm tra là `384aec6` trên nhánh `main`. Có 10 phát hiện. Tám mục đầu đã tái hiện được trên môi trường cục bộ. Hai mục cuối được xác định bằng cách đối chiếu quy tắc giữa các màn hình và API.

## Kết quả thực thi

| Phần kiểm tra | Kết quả |
| --- | --- |
| Backend | 533/533 bài Jest và 154/154 bài E2E đạt. E2E dùng MongoDB 7 replica set và Redis 7 riêng. |
| Frontend | 254/254 bài Vitest đạt. Cả 4 kịch bản Playwright với dữ liệu mô phỏng đạt khi chạy lại trên Edge. Lượt đầu trong sandbox có 1 kịch bản gặp `ERR_NETWORK_ACCESS_DENIED`. |
| Kiểm tra mã và build | TypeScript và ESLint đạt ở cả hai phần. NestJS build thành công. Next.js build thành công ở cả chế độ mock và live. |
| Nghiệp vụ xuyên suốt | Script `test:workflow` đạt 17 bước từ khởi tạo quản trị viên, tạo lớp, ghi danh, giao bài đến nộp bài, chấm điểm và kiểm tra dữ liệu lưu trong MongoDB. |
| Trình duyệt kết nối API thật | Đăng nhập được ở cả ba vai trò. Đã mở các trang bài tập, lịch, luyện đề, thông báo và gia hạn của học viên, các trang lớp, bài tập và ngân hàng đề của giáo viên, các trang người dùng, khóa học và nhật ký của quản trị viên. |

## Các lỗi đã tái hiện

| Ưu tiên | Tình huống và kết quả thực tế | Cách sửa và kiểm thử hồi quy |
| --- | --- | --- |
| 1 · Cao | **Bài lên lịch bị bỏ sót.** Tạo bài sắp mở và giữ máy chủ chạy. Đến giờ, API danh sách trả `isAvailable=true` nhưng thiếu `exerciseId` vì bản ghi còn là `scheduled`. Sau hạn, chạy quét quá hạn vẫn để bài của học viên ở `not_started`. | Dùng chung quy tắc xác định thời điểm mở bài cho danh sách, phòng thi và bộ quét. Xử lý cả bài đã đến hạn nhưng còn ở trạng thái `scheduled` hoặc `available`. Kiểm thử trước giờ mở, trong giờ làm và sau hạn trong cùng một phiên máy chủ. |
| 2 · Cao | **API nhận lịch tự mâu thuẫn.** Gửi `openAt` ngày 13/12 kèm `dueAt` ngày 11/12 vẫn tạo được bản nháp với HTTP 201. Gửi `assignedDate=2027-02-31` cũng được chấp nhận. Bản ghi giữ ngày 31/02 trong khi giờ mở thực tế rơi vào ngày 03/03 theo giờ Việt Nam. | Quy về một cặp thời điểm rồi kiểm tra giờ mở nhỏ hơn hạn nộp cho mọi cách nhập. Xác thực ngày có tồn tại trước khi chuyển sang UTC. Bổ sung ca ngày nhuận, ngày không tồn tại và hạn đảo ngược cho cả hai tên trường `deadlineAt`, `dueAt`. |
| 3 · Cao | **Đổi từ Full Test sang một phần thi báo thành công nhưng dữ liệu giữ nguyên.** Gửi yêu cầu cập nhật với `requiredScope=PART` và mã phần đọc hợp lệ. API trả 200, MongoDB vẫn lưu `FULL` và thiếu `requiredPartId`. | Lưu phạm vi và mã phần thi cùng nhau, đồng bộ tập câu hỏi cho các lượt làm mới. Nếu đã có lượt làm và quy chế cấm đổi đề, trả lỗi rõ ràng. Kiểm tra lại dữ liệu sau khi cập nhật và phạm vi thực tế khi bắt đầu làm bài. |
| 4 · Cao | **Trang “Bài tập của tôi” thiếu bài khi vượt 100.** Dữ liệu thử có 109 bài. API trả tổng 109, trình duyệt chỉ lấy trang 1, hiển thị 100 thẻ và ghi “Tất cả 100”. Người học không thể chuyển sang 9 bài còn lại trên màn hình này. | Phân trang danh sách và tính tổng từng bộ lọc trên toàn bộ dữ liệu. Kiểm thử học viên có ít nhất 101 bài và bài cần tìm nằm ở trang 2. |
| 5 · Trung bình | **Bài đã hết quyền làm lại vẫn nằm trong “Đang mở” và “Cần làm lại”.** Với một lượt CBT đã nộp dưới ngưỡng và cấu hình `allowRetake=false`, trình duyệt vẫn hiển thị bài ở cả hai tab. | Để API tính quyền bắt đầu hoặc làm lại từ hạn riêng, trạng thái, quy chế và số lượt còn lại. Dùng kết quả đó cho cả tab và nút hành động. Kiểm thử cả trường hợp cấm làm lại và trường hợp đã dùng hết số lượt. |
| 6 · Trung bình | **Trễ lần hai có điểm phạt mới nhưng thiếu thông báo.** Trễ lần đầu, được gia hạn, rồi trễ hạn mới. Hai lần quét đều ghi thêm một khoản phạt, khoản đầu được hoàn, nhưng MongoDB chỉ có một thông báo quá hạn cho học viên. | Gắn khóa chống gửi trùng với từng giao dịch phạt. Kiểm tra mỗi lần trễ có một thông báo và việc chạy lại bộ quét trên cùng lần trễ giữ nguyên số thông báo. |
| 7 · Trung bình | **Hai thao tác hủy buổi đã hoàn thành cho kết quả trái nhau.** Trên cùng một buổi học, thao tác hủy chuyên biệt trả 422. Thao tác sửa thông tin với trạng thái `cancelled` trả 200 và đổi dữ liệu thành công. | Dùng chung quy tắc chuyển trạng thái cho cả hai thao tác. Kiểm tra trạng thái lưu trong cơ sở dữ liệu sau từng yêu cầu. |
| 8 · Trung bình | **Thời gian làm CBT vượt thời lượng cho phép.** Tạo bài giới hạn 1 giây và để máy chủ nhận thao tác nộp sau 5 giây. Bài được tự chốt và kết quả ghi thời gian làm là 5 giây. Bài mở lại sau một thời gian dài cũng đi qua cách tính này. | Khi tự chốt, giới hạn thời gian làm ở `expiresAt`. Có thể lưu riêng thời điểm máy chủ xử lý để phục vụ nhật ký. Kiểm thử nộp đúng giờ, tải lại sau hạn và tự chốt khi quay lại muộn. |

## Hai điểm không nhất quán trong quy tắc hiển thị

| Ưu tiên | Bằng chứng | Phương án |
| --- | --- | --- |
| 9 · Trung bình | **Hai bảng quy đổi band cho kết quả khác nhau.** Với cùng đầu vào 90%, hàm của kết quả CBT trả 9.0, hàm dùng cho thống kê trên dashboard trả 8.5. Đây là so sánh cùng tỷ lệ đầu vào. Dashboard có thể lấy trung bình nhiều bài. | Chọn bảng quy đổi nghiệp vụ cho từng kỹ năng và dùng chung ở các nơi cần so sánh. Nếu hai chỉ số có ý nghĩa khác nhau, đặt tên và giải thích rõ. Kiểm thử tại các mốc chuyển band. |
| 10 · Thấp | **Hướng dẫn cho học viên luôn ghi ngưỡng 70%.** Backend cho phép đổi ngưỡng đạt theo bài. Tiêu đề tab và mô tả mở đáp án trên trang danh sách vẫn ghi 70%, kể cả khi bài yêu cầu 80%. | Dùng “đạt ngưỡng của bài” ở danh sách có nhiều bài và hiển thị `passThreshold` thực tế ở màn hình từng bài. Kiểm thử với hai bài có ngưỡng khác nhau. |

## Vị trí đối chiếu

| Mục | Vị trí chính |
| --- | --- |
| 1 | [Đồng bộ lúc khởi động và danh sách học viên](../../Backend/src/modules/assignments/assignments.service.ts), [bộ quét quá hạn](../../Backend/src/modules/deadlines/deadlines.service.ts) |
| 2 | [Kiểm tra và tính lịch giao bài](../../Backend/src/modules/assignments/assignments.service.ts), [chuyển ngày học sang UTC](../../Backend/src/common/utils/timezone.util.ts) |
| 3 | [Trường cập nhật mà API chấp nhận](../../Backend/src/modules/assignments/dto/update-assignment.dto.ts), [hàm cập nhật bài tập](../../Backend/src/modules/assignments/assignments.service.ts) |
| 4, 5, 10 | [Danh sách, bộ lọc và nội dung hướng dẫn](../../frontend/src/app/student/assignments/page.tsx), [nút hành động trên thẻ bài tập](../../frontend/src/components/student/assignment-card.tsx) |
| 6 | [Tạo thông báo sau khi ghi điểm phạt](../../Backend/src/modules/deadlines/deadlines.service.ts), [xử lý thông báo đã tồn tại](../../Backend/src/modules/notifications/notifications.service.ts) |
| 7 | [Sửa và hủy buổi học](../../Backend/src/modules/lessons/lessons.service.ts) |
| 8, 9 | [Chốt giờ và tính kết quả CBT](../../Backend/src/modules/exam-attempts/exam-attempts.service.ts), [quy đổi band trên dashboard](../../Backend/src/modules/dashboard/dashboard.service.ts) |

Phạm vi kiểm tra là mã hiện tại và dữ liệu thử cục bộ. Việc gửi email thật qua SMTP, lưu trữ R2 và hoạt động của bản triển khai production chưa được kiểm chứng trong đợt này.
