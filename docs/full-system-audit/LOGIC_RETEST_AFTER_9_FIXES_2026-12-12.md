# Kiểm tra nghiệp vụ sau đợt sửa 9 lỗi

Kiểm tra ngày 12/12/2026 trên bản làm việc cục bộ gồm các thay đổi chưa commit sau `7b498c7`. Các mốc giờ dùng giờ Việt Nam. Đã tái hiện 12 vấn đề, trong đó 8 mục được đề xuất ưu tiên cao. Không kết luận phiên bản nào bắt đầu phát sinh lỗi.

## 8 vấn đề nên xử lý trước

| Mục | Các bước và kết quả quan sát | Điều cần kiểm thử sau khi sửa |
| --- | --- | --- |
| 1. CBT đạt 100% vẫn bị phạt | Lưu 20 đáp án đúng lúc 21:25:21.075, hạn 21:25:26.450. Chạy quét sau hạn rồi nộp không gửi thêm đáp án lúc 21:25:27.292. Máy chủ ghi `AUTO_SUBMITTED`, 100%, đạt. Sổ giao dịch vẫn còn +1 sau lần quét tiếp theo. Edge hiện cả “Đã đạt” và “Có điểm phạt quá hạn”. | Khi chỉ dùng đáp án đã lưu đúng hạn, thứ tự quét và chấm phải cho cùng điểm phạt. |
| 2. Gia hạn trong lúc thi vẫn bị cắt giờ theo hạn cũ | CBT 600 giây, chỉ một lượt. Hạn ban đầu 21:25:58.380. Khi học viên đang làm, giáo viên lùi hạn đến 22:25:53.636. API xác nhận hạn mới nhưng phiên vẫn hết giờ lúc 21:25:58.380. Gửi đủ đáp án đúng sau hạn cũ, vẫn trong 600 giây, được 0% và không thể thi lại. | Khi đổi hạn, tính lại phần thời gian còn được phép dùng trong thời lượng gốc. Không cấp lại trọn thời lượng. |
| 3. Nộp lại cùng yêu cầu mất thêm lượt | Bài thường có tối đa 2 lượt. Gửi lại cùng nội dung với cùng `Idempotency-Key` đến API nộp của học viên. Cả hai trả 201, hai mã kết quả khác nhau, lượt 1 và 2. Giao diện báo hết lượt. | Gửi lại cùng yêu cầu sau mất kết nối phải trả về lần nộp đã ghi nhận và chỉ tính một lượt. |
| 4. Làm tròn khiến kết quả đạt và quyền xem đáp án mâu thuẫn | Đúng 2/3 câu, yêu cầu 66,67%. CBT trả 66,67% và trượt. Danh sách, Edge và trang xem lại bài báo đạt. API xem lại bài tập trả 200, hai API đáp án và xem lại CBT trả 403. Sau hạn bị phạt +1. | Dùng chung một quy tắc so sánh cho chấm điểm, hiển thị, xem đáp án và phạt. |
| 5. Đã rời lớp vẫn bị phạt | Nộp 50% khi ngưỡng 70%, sau đó giáo viên cho học viên rời lớp trước hạn. Bài đã nộp còn trạng thái `submitted`, bài chưa làm chuyển `excused`. Đợi qua hạn và quét, bài đã nộp bị +1, bài chưa làm không bị phạt. | Khi học viên mất quyền làm bài trước hạn, kiểm tra cả bài đã nộp chưa đạt. Giữ lịch sử điểm. |
| 6. Lượt CBT làm lại tiếp tục ghi điểm sau khi rời lớp | Học viên nộp lần đầu chưa đạt rồi bắt đầu lần hai. Cho rời lớp thành công, sau đó nộp lượt hai. API trả 200 và ghi đạt 100%. | Áp dụng tình trạng ghi danh hiện tại khi lưu và nộp lượt đang mở. |
| 7. Bài thu hồi vẫn hiện trên trang tổng quan và còn đọc được nội dung | Giáo viên chuyển bài đã giao về `draft`. Danh sách bài tập ẩn bài nhưng trang tổng quan Edge hiện “Đang mở” và “Bắt đầu làm bài”. API chi tiết học viên trả 200, `exercise.isLocked=false`, có đoạn đọc và 2 câu hỏi. | Bản nháp phải được ẩn đồng nhất. Kiểm tra riêng quyền xem lịch sử đã nộp. Việc bắt đầu lượt CBT mới cho bản nháp đã bị chặn ở đợt sửa trước. |
| 8. Hạn riêng đã duyệt bị rút ngắn khi trùng giờ với hạn chung | Hạn riêng đã duyệt là 21:55:27.412. Giáo viên đặt hạn chung trùng mốc này rồi rút hạn chung về 21:33:26.868. Bản ghi gia hạn vẫn là `approved` với hạn 21:55:27.412, nhưng hạn thực tế của học viên đã bị rút theo. | Nhận diện hạn riêng theo quyết định gia hạn, kể cả khi hai mốc giờ tạm thời bằng nhau. |

## 4 vấn đề còn lại

| Mục | Các bước và kết quả quan sát | Điều cần kiểm thử sau khi sửa |
| --- | --- | --- |
| 9. Gia hạn bị trừ vào hạn mức dù không thể làm bài | Một yêu cầu cho bài thu hồi và một yêu cầu cho bài hết lượt đều được duyệt. Học viên không thể nộp lại, API trả 400 ở bài hết lượt. Cùng một yêu cầu hợp lệ khác, tổng đã dùng là 3/3. Yêu cầu tiếp theo cho bài còn làm được bị từ chối. | Kiểm tra điều kiện trước khi hiển thị nút xin gia hạn và trước khi trừ hạn mức. |
| 10. Tổng quan cho làm lại bài hết lượt và tính cả bài được miễn | Trên Edge, bài hết 1/1 và 2/2 lượt vẫn có “Làm lại bài” trên tổng quan, trong khi danh sách báo “Không còn lượt làm bài”. Tổng quan tính 15 bài hôm nay, danh sách tính 13. Hai bài chênh lệch là một bản nháp và một bài được miễn. API hạn sắp tới cũng chứa bài đã quá hạn. | Dùng cùng điều kiện lọc và quyền làm bài trên các màn hình. |
| 11. Giao bài có hạn trong quá khứ gây phạt ngay | Ghi danh trước, sau đó giáo viên tạo bài có hạn trước lúc ghi danh. Hệ thống vẫn giao bài và phạt +1 ngay lần quét đầu. Đối chứng với bài tạo trước khi ghi danh, hệ thống bỏ qua đúng. | Chặn giao bài đã hết hạn hoặc xác định rõ chế độ nhập lịch sử không tự phạt. |
| 12. Kết quả làm lại báo sai quyền đã mở | Bài Reading lần đầu 100%, lần hai 50%. API nộp của học viên trả `bestScore=100` nhưng `answerReviewUnlocked=false` và `translationAvailable=false`. Chi tiết bài vẫn cho xem đáp án. API nộp theo mã bài còn trả `bestScore=50` cho cùng tình huống. | Phân biệt điểm lần nộp hiện tại và quyền đã mở theo thành tích tốt nhất. |

## Hai trường hợp cần xác nhận quy định, chưa tính vào 12 mục

- Học viên ghi danh sau hạn nên không nhận bài. Khi giáo viên lùi hạn chung sang tương lai, học viên đó vẫn không tự nhận bài. Cần xác định có giao bổ sung cho người mới khi mở lại hay không.
- Nếu hạn chung mới muộn hơn hạn riêng đã duyệt, hiện hệ thống vẫn giữ hạn riêng sớm hơn. Cần xác định học viên có được hưởng mốc muộn hơn không. Mục 8 là tình huống khác, hạn riêng đã được duyệt nhưng bị rút ngắn.

## Vị trí đối chiếu

- Mục 1–2 liên quan đến [quét quá hạn](../../Backend/src/modules/deadlines/deadlines.service.ts#L107), [chấm CBT](../../Backend/src/modules/exam-attempts/exam-attempts.service.ts#L1175), [hạn của lượt thi](../../Backend/src/modules/exam-attempts/exam-attempts.service.ts#L771) và [xử lý đổi hạn chung](../../Backend/src/modules/assignments/assignment-progress.service.ts#L37).
- Mục 3–4 liên quan đến [khóa gửi lại](../../frontend/src/lib/api/client.ts#L307), [tiếp nhận bài nộp](../../Backend/src/modules/submissions/student-assignments.controller.ts#L532), [đếm lượt](../../Backend/src/modules/submissions/submissions.service.ts#L361), [làm tròn điểm CBT](../../Backend/src/modules/exam-attempts/exam-attempts.service.ts#L1090) và [xác định bài đạt](../../Backend/src/modules/submissions/student-assignments.controller.ts#L182).
- Mục 5–6 liên quan đến [rời lớp](../../Backend/src/modules/enrollments/enrollments.service.ts#L263), [điều kiện quét](../../Backend/src/modules/deadlines/deadlines.service.ts#L235) và [kiểm tra lượt CBT](../../Backend/src/modules/exam-attempts/exam-attempts.service.ts#L208).
- Mục 7–10 liên quan đến [quyền đọc đề](../../Backend/src/modules/submissions/student-assignments.controller.ts#L430), [đồng bộ hạn riêng](../../Backend/src/modules/assignments/assignment-progress.service.ts#L39), [duyệt gia hạn](../../Backend/src/modules/extensions/extensions.service.ts#L238), [nút xin gia hạn](../../frontend/src/components/student/assignment-card.tsx#L221) và [lọc bài trên tổng quan](../../Backend/src/modules/dashboard/dashboard.service.ts#L534).
- Mục 11–12 liên quan đến [giao bài](../../Backend/src/modules/assignments/assignments.service.ts#L1946), [ghi danh](../../Backend/src/modules/enrollments/enrollments.service.ts#L322), [kết quả theo mã bài](../../Backend/src/modules/submissions/submissions.service.ts#L799) và [quyền sau khi nộp](../../Backend/src/modules/submissions/student-assignments.controller.ts#L582).

## Phạm vi

Dùng API cục bộ, Edge, MongoDB và Redis cô lập. Học viên và dữ liệu đều là dữ liệu thử. Các lần quét được gọi chủ động qua API. Không đo tần suất xảy ra trên máy chủ thật. Hai vấn đề đã hoãn về giới hạn 24 giờ và xóa buổi học nằm ngoài phạm vi. Không sửa mã ứng dụng hay dữ liệu production.

## Kiểm thử tự động

- Backend đạt 550/550 kiểm thử đơn vị và 166/166 kiểm thử tích hợp. Quy trình 17 bước cũng đạt. Jest có cảnh báo vượt ngưỡng bộ nhớ. Máy chủ bản build trả HTTP 200 khi kiểm tra riêng cả ba đường dẫn `live`, `ready` và `memory`.
- Vitest đạt 256/257 lần đầu. Ca [đồng bộ từ vựng khi lưu nháp](../../frontend/src/components/ui/package-d-modals-and-builder.test.tsx#L486) hết thời gian chờ. Chạy lại cả bộ với 4 tiến trình đạt 257/257.
- Playwright trên Edge với API mô phỏng đạt 3/4 ở giới hạn mặc định. [Ca kiểm tra CBT, giao bài và chấm dịch](../../frontend/e2e/ielts-lms.spec.ts#L489) hai lần hết 45 giây trước khi chuyển trang sau khi giao bài. Chạy riêng với giới hạn 120 giây hoàn thành trong 53,3 giây. Thời gian này là cho cả ca, không phải riêng bước giao bài. Không thay đổi cấu hình dự án.
