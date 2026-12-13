# Kết quả kiểm thử RISE IELTS ngày 12/12/2026

Trên nhánh `main` tại `8eebc53`, cả 949 test tự động đều đạt. Khi kiểm tra thêm các tình huống nghiệp vụ, mình tái hiện được 12 vấn đề và tìm thấy một khác biệt trong cách tính band cần xác nhận. Ba mục về khóa học chưa được ghi trong [báo cáo lần trước](LOGIC_RETEST_2026-12-12.md). Chưa xác định phiên bản đầu tiên phát sinh các lỗi này.

## Kiểm tra lại sau khi sửa

Đã sửa 12 mục trên bản làm việc cục bộ. Các mục bên dưới ghi lại hành vi trước khi sửa ở `8eebc53`. Sau khi sửa, cả 963 test đều đạt, gồm 548 Jest, 155 E2E backend, 256 Vitest và 4 Playwright. TypeScript và ESLint đạt ở cả hai phía. Quy trình 17 bước cũng đạt.

| Mục | Kết quả kiểm tra với API cục bộ và dữ liệu thử |
| --- | --- |
| 1–2 | Khi đến giờ mở, học viên nhận được mã bài. Sau hạn, bộ quét chuyển bài sang `overdue`. API trả 400 khi tạo hoặc sửa với ngày 31/02 hay hạn nộp trước giờ mở. |
| 3 | Đổi sang `PART` lưu đúng mã phần. Khi giáo viên công bố bài, học viên chỉ nhận 10 câu của phần được chọn. Đổi lại phạm vi trong lúc học viên đang thi trả 409. |
| 4, 8, 12 | Trên Edge, 6 trang hiển thị đủ 109 bài riêng biệt. Tab “Đang mở” đếm đúng 105 bài. Thẻ CBT yêu cầu 80% hiển thị đúng ngưỡng, báo hết lượt và không còn trong hai tab đề xuất làm bài. |
| 5–7 | Lớp khai giảng vào ngày mai chỉ hiện ở “Sắp mở” trong hai tab đã kiểm tra. Thông báo ghi đúng “sắp mở”. Duyệt lại lớp đã kết thúc trả 409 và giữ nguyên trạng thái. |
| 9–11 | Hai lần trễ tạo hai thông báo. Quét lại không thêm điểm phạt. Cả hai cách hủy buổi đã hoàn thành đều trả 422. Bài giới hạn một giây ghi nhận một giây khi nộp sau năm giây. |

CBT dùng cùng thang ước tính nội bộ với dashboard. Lượt thử đúng 9/10 câu trả 90% và band 8.5. Bản sửa chưa triển khai lên production và không thay đổi các bản ghi cũ.

## Bốn lỗi nên sửa trước

| Mục | Cách tái hiện và kết quả | Kết quả mong đợi |
| --- | --- | --- |
| 1. Bài lên lịch bị bỏ qua | Tạo bài với `action=schedule`, giữ máy chủ chạy qua giờ mở và hạn nộp. Trước giờ mở, `isAvailable=false`. Đến giờ, `GET /assignments/mine` trả `isAvailable=true` nhưng thiếu `exerciseId`. Sau hạn, `POST /deadlines/process-overdue` trả `evaluatedCount=0`. MongoDB vẫn lưu `scheduled` và `not_started`. | Học viên nhận đủ dữ liệu khi đến giờ làm. Bộ quét nhận diện bài đã quá hạn dù máy chủ không khởi động lại. |
| 2. Lịch giao bài không hợp lệ | Gửi hai bản nháp qua `POST /assignments`. Một bài mở ngày 13/12/2026, hạn `dueAt` ngày 11/12/2026. Bài còn lại dùng `assignedDate=2027-02-31`. Cả hai trả 201. Bài thứ hai lưu ngày 31/02 nhưng giờ mở là 06h ngày 03/03/2027 theo giờ Việt Nam. | Từ chối ngày không tồn tại và hạn nộp trước giờ mở, kể cả khi dùng tên trường `dueAt`. |
| 3. Đổi phạm vi thi không được lưu | Tạo đề Reading hai phần, giao bản nháp `FULL` rồi gửi `PATCH /assignments/:id` với `requiredScope=PART` và `requiredPartId` của phần thứ nhất. API trả 200 nhưng MongoDB vẫn lưu `FULL` và thiếu mã phần thi. | Lưu cả phạm vi và mã phần thi, hoặc trả lỗi nếu thao tác bị cấm. |
| 4. Học viên không thấy đủ bài | Chuẩn bị 109 bài bằng dữ liệu thử, trong đó có 105 bản ghi mô phỏng thêm trong MongoDB. API trả 100 và 9 bài ở hai trang, đủ 109 mã riêng biệt. Trên Edge, trang “Bài tập của tôi” chỉ gọi trang 1, hiển thị “Tất cả 100” và không có nút sang trang. | Có thể xem đủ 109 bài. Tổng và bộ lọc phải tính trên toàn bộ danh sách. |

## Ba vấn đề về khóa học

| Mục | Bằng chứng | Kết quả mong đợi |
| --- | --- | --- |
| 5. Một lớp nằm trong hai tab | Ngày 12/12, quản trị viên tạo lớp qua API với `startAt=2026-12-13T00:00:00+07:00`, bỏ trống `status`. API lưu `active`. Trên Edge, giáo viên thấy cùng mã lớp ở cả “Đang hoạt động” và “Sắp mở”. Tạo qua giáo viên rồi duyệt với cùng giờ bắt đầu lại cho `upcoming`. | Hai luồng cùng dùng ngày Việt Nam để xác định trạng thái. Lớp ngày mai chỉ nằm ở “Sắp mở” trong hai tab này. |
| 6. Duyệt lại làm mở lớp đã kết thúc | Tạo lớp `completed` có ngày kết thúc là hôm qua. Quản trị viên gọi `POST /courses/:id/approve`. API trả 200 và MongoDB đổi thành `active`. Thử trực tiếp qua API, chưa thấy nút duyệt ở dòng lớp đã kết thúc. | Chỉ cho phép duyệt lớp `pending_approval`. Giữ nguyên trạng thái nếu thao tác không hợp lệ. |
| 7. Thông báo sai trạng thái | Duyệt lớp do giáo viên tạo, bắt đầu ngày mai. API trả `upcoming`, giao diện hiện “Sắp mở” nhưng thông báo lưu cho giáo viên ghi lớp đã chuyển sang trạng thái hoạt động. | Thông báo phản ánh trạng thái sau khi duyệt. |

## Năm vấn đề còn lại đã tái hiện

| Mục | Bằng chứng | Kết quả mong đợi |
| --- | --- | --- |
| 8. Vẫn mời làm lại khi đã hết quyền | Nộp CBT dưới ngưỡng với `allowRetake=false`. Bài vẫn nằm ở “Đang mở” và “Cần làm lại”, có nút “Làm lại bài”. Gọi API bắt đầu lại trả 400. | Bộ lọc và nút hành động phản ánh đúng quyền làm lại. |
| 9. Thiếu thông báo khi trễ hạn lần hai | Để bài trễ hạn, chạy quét, xin gia hạn được tự động duyệt rồi để trễ tiếp và quét lại. MongoDB ghi các giao dịch điểm `+1, -1, +1` nhưng chỉ có một thông báo `overdue` cho bài đó. | Mỗi lần phạt mới có một thông báo. Quét lại cùng lần phạt không gửi trùng. |
| 10. Hủy buổi đã hoàn thành cho hai kết quả | Đổi buổi sang `completed`. Cùng giáo viên gọi `PATCH /lessons/:id/cancel` nhận 422. Gửi `PATCH /lessons/:id` với `status=cancelled` nhận 200 và dữ liệu thực sự đổi. | Cả hai thao tác cùng áp dụng quy tắc chuyển trạng thái. |
| 11. Thời gian CBT vượt giới hạn | Đặt `durationSecondsOverride=1`, đợi khoảng 5 giây rồi nộp. API nộp bài và API kết quả đều trả `timeSpentSeconds=5`. | Giới hạn thời gian làm bài ở giờ hết hạn. Chưa có bằng chứng hệ thống chấp nhận câu trả lời muộn. |
| 12. Hướng dẫn ngưỡng đạt sai | Cùng màn hình hiển thị thẻ bài yêu cầu 80% nhưng tên tab và hướng dẫn mở đáp án ghi cố định 70%. | Dùng ngưỡng của từng bài và mô tả chung cho danh sách có nhiều ngưỡng. |

## Khác biệt cần xác nhận

Ở đầu vào 90%, hàm quy đổi của CBT cho band 9.0, hàm của dashboard cho 8.5. Đây là kết quả đối chiếu mã. Dashboard có thể dùng trung bình nhiều bài. Cần xác nhận hai nơi có chủ đích dùng thang khác nhau hay không.

## Kết quả chạy và phạm vi

| Kiểm tra | Kết quả |
| --- | --- |
| Jest backend | 536/536, 38 bộ |
| E2E backend | 154/154, 11 bộ, MongoDB 7 replica set và Redis 7.4 riêng |
| Vitest frontend | 255/255, 45 tệp |
| Playwright với dữ liệu mô phỏng | 4/4 trên Edge, gồm kiểm tra khả năng tiếp cận bằng Axe |
| Quy trình tích hợp riêng | Đạt 17 bước của `npm run test:workflow`, từ khởi tạo quản trị viên đến kiểm tra dữ liệu sau chấm bài |
| TypeScript, ESLint và build | TypeScript đạt cả hai phía. NestJS và Next.js ở chế độ mock và live đều build được. ESLint có một cảnh báo import `ApiError` chưa dùng tại [query-state.tsx, dòng 6](../../frontend/src/components/ui/query-state.tsx#L6). |

Lượt E2E đầu không khởi tạo được ứng dụng do mình đặt `STORAGE_TYPE=local`. Sau khi chỉnh môi trường thử thành `disk`, cả 11 bộ đạt mà không cần sửa mã. Trong tiến trình Jest, kiểm tra heap có lúc vượt ngưỡng. Bộ test cho phép 200 hoặc 503 ở đường dẫn này. Khi kiểm tra riêng máy chủ chạy bản build, cả `/health/live`, `/health/ready` và `/health/memory` đều trả 200.

Kiểm tra trên Windows, Node.js 24.14.1 và dữ liệu thử cục bộ. Đã dùng Edge kết nối API thật trên máy cho các màn hình bài tập học viên và khóa học giáo viên. Chưa kiểm tra production, gửi email thật qua SMTP, lưu trữ R2 hoặc build Docker image triển khai.

## Vị trí đối chiếu

- Mục 1–3 liên quan đến [xử lý lịch và danh sách](../../Backend/src/modules/assignments/assignments.service.ts#L1302), [kiểm tra ngày](../../Backend/src/modules/assignments/assignments.service.ts#L539), [cập nhật bài](../../Backend/src/modules/assignments/assignments.service.ts#L1651) và [quét quá hạn](../../Backend/src/modules/deadlines/deadlines.service.ts#L142).
- Mục 4, 8 và 12 nằm ở [bộ lọc bài tập](../../frontend/src/app/student/assignments/page.tsx#L38) và [thẻ bài tập](../../frontend/src/components/student/assignment-card.tsx#L71).
- Mục 5–7 liên quan đến [tạo khóa học](../../Backend/src/modules/courses/courses.service.ts#L212), [duyệt và gửi thông báo](../../Backend/src/modules/courses/courses.service.ts#L262) và [lọc trạng thái](../../Backend/src/modules/courses/courses.service.ts#L396).
- Mục 9–11 liên quan đến [khóa chống lặp thông báo](../../Backend/src/modules/deadlines/deadlines.service.ts#L361), [sửa và hủy buổi](../../Backend/src/modules/lessons/lessons.service.ts#L251) và [tính thời lượng thi](../../Backend/src/modules/exam-attempts/exam-attempts.service.ts#L1568).
- Hai bảng band nằm trong [kết quả CBT](../../Backend/src/modules/exam-attempts/exam-attempts.service.ts#L1552) và [dashboard](../../Backend/src/modules/dashboard/dashboard.service.ts#L62).
