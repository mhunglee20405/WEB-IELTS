# RISE IELTS — Kiểm tra luồng và kế hoạch sửa ngày 20/12/2026

**Khuyến nghị giữ bản phát hành có tính điểm phạt tự động cho đến khi xử lý 7 lỗi P1.** Tổng cộng có 13 nhóm lỗi tái hiện trên máy. Các lỗi P1 có thể làm thay đổi điểm, hạn nộp hoặc phạm vi quyết định của giáo viên. Sáu lỗi P2 ảnh hưởng đến việc làm bài, quản lý dữ liệu và cách hiển thị.

## Phạm vi và bằng chứng

Đối chiếu mã ở `main` tại `c8b9758` và [quy tắc RISE 4.0](../superpowers/specs/2026-12-19-rise-v4-full-21-screens-design.md#L52). Chạy trên Windows với Node 24.14.1, MongoDB 8.3.2 replica set riêng, Redis 7.4 và Edge. Dùng dữ liệu cục bộ do kiểm thử tạo. Các ca có ghi “mô phỏng” dùng thêm bản ghi hoặc mốc thời gian dựng trong MongoDB để kiểm tra tình huống khó chờ theo thời gian thực.

| Kiểm tra | Kết quả cuối |
| --- | --- |
| Backend | TypeScript, ESLint không tự sửa và Nest build đạt. Jest 641/641, E2E 177/177 trong 12 bộ |
| Frontend | TypeScript, ESLint, Next.js build cả mock và live đạt. Vitest 348/348, Playwright trên Edge với dữ liệu mô phỏng 4/4 |
| Tích hợp | `npm run test:workflow` đạt 17 bước, từ khởi tạo admin, cấp tài khoản, tạo lớp, ghi danh, giao bài, lịch học đến nộp, chấm và đối chiếu dữ liệu |
| Trình duyệt với API thật trên máy | Đăng nhập ba vai trò. Kiểm tra lớp, bài tập, bài quá hạn, điểm phạt, dashboard, duyệt đơn, nhật ký admin, người dùng và cấu hình. Kiểm tra thêm chiều rộng 390 px trên một số màn hình |

Tổng 1.170 test tự động đạt. Quy trình 17 bước và các ca bổ sung được tính riêng. Trong lúc rà soát, nhánh cập nhật từ `e37f880` lên `c8b9758`. Hai lỗi Axe ban đầu ở lịch học chế độ tối và nút tua Listening đã hết khi chạy lại bản mới. Các tệp kiểm thử backend đang làm dở ở đầu lượt khớp với bản đã commit. Lỗi thiếu tệp gốc và đường dẫn thư viện khi dựng bản sao đã được xử lý trong môi trường thử.

Chưa đánh giá production, SMTP và R2 thật, triển khai Docker toàn hệ thống, tải đồng thời lớn hay mọi tổ hợp trình duyệt. Bộ quét được kích hoạt qua API để kiểm soát thứ tự, chưa chạy theo lịch qua đêm. Các ca bổ sung dưới đây là kết quả kiểm thử thủ công, chưa nằm trong bộ CI.

## P1 — Ưu tiên trước khi phát hành

### 01. Học viên mới bị phạt cho ngày trước khi vào lớp

Mô phỏng một lớp đã hoạt động và có mục tiêu chép chính tả đã công bố từ trước. Ghi danh qua API ngày 20/12 theo giờ Việt Nam. Chạy `POST /deadlines/process-overdue` cho lớp này tạo hai giao dịch +1 cho ngày 18 và 19/12. Bộ quét lấy học viên hiện đang học rồi áp dụng cả khoảng xét lùi tối đa bảy ngày.

Sửa [danh sách học viên](../../Backend/src/modules/deadlines/deadlines.service.ts#L657) và [vòng tính phạt](../../Backend/src/modules/deadlines/deadlines.service.ts#L768) để kiểm tra thời gian ghi danh của từng người trong từng ngày. Kiểm thử vào lớp muộn, nghỉ rồi vào lại, ngày sát nửa đêm và trường hợp học viên cũ vẫn bị tính đúng.

### 02. Cấu hình 0 điểm vẫn phát sinh phạt và nhãn sai

Admin đặt `overduePenaltyPoints=0`. Quét một mục tiêu chưa hoàn thành với bài nghe đã công bố và ghi danh hợp lệ vẫn tạo +1. Với bài tập thường, không có giao dịch nhưng `penaltyApplied=true` và Edge hiện “Có điểm phạt”.

[Mục tiêu ngày](../../Backend/src/modules/deadlines/deadlines.service.ts#L751) dùng `|| 1` nên thay cả số 0. [Bài tập thường](../../Backend/src/modules/deadlines/deadlines.service.ts#L434) ghi dấu phạt trước [điều kiện cộng điểm](../../Backend/src/modules/deadlines/deadlines.service.ts#L519). Giữ nguyên giá trị 0. Chỉ ghi dấu và thông báo có phạt khi thật sự có khoản phạt hiệu lực. Kiểm tra các mức 0, 1, 3 trên cả hai loại, đối chiếu sổ điểm, tổng lưu sẵn và giao diện.

### 03. Cùng nộp đạt sau hạn nhưng điểm phụ thuộc lúc quét

Tạo hai bài Reading cùng hạn. Nộp đúng toàn bộ bài A sau hạn 176 ms, chạy quét, nộp đúng bài B sau hạn 251 ms rồi quét lại. Cả hai đều đạt. A có 0 khoản phạt, B có 1. [Bộ quét](../../Backend/src/modules/deadlines/deadlines.service.ts#L147) bỏ qua bài mà [luồng nộp](../../Backend/src/modules/submissions/submissions.service.ts#L496) đã chuyển sang đạt. Lịch quét mặc định là [mỗi phút](../../Backend/src/modules/jobs/schedulers/deadline.scheduler.ts#L29).

Xác định nghĩa vụ tại hạn hiệu lực bằng thời điểm đạt và lịch sử nộp. Dùng chung quy tắc ghi phạt cho bộ quét và luồng chấm. Chống ghi trùng theo học viên, bài và kỳ hạn. Kiểm tra cả hai thứ tự, quét đồng thời, bài được gia hạn và CBT tự nộp đáp án đã lưu đúng giờ. Ca tái hiện trực tiếp dùng bài thường.

### 04. Duyệt miễn mục tiêu sau lúc quét không hoàn điểm

Mô phỏng đơn chờ từ hôm qua cho học viên đã vào lớp từ trước. Quét tạo +1. Giáo viên duyệt theo nhóm, API báo `waivedDailyGoalsCount=1`. Quét lại vẫn còn khoản +1 hiệu lực cùng ngày. [Luồng duyệt](../../Backend/src/modules/extensions/extensions.service.ts#L1335) chỉ tăng bộ đếm. [Bộ quét](../../Backend/src/modules/deadlines/deadlines.service.ts#L783) bỏ qua lần tính tiếp theo.

Khi duyệt, đối chiếu học viên, mã mục tiêu và ngày Việt Nam. Hoàn đúng khoản còn hiệu lực, đồng bộ tổng điểm trong cùng giao dịch. Kiểm thử duyệt trước và sau quét, duyệt lặp và đơn bị từ chối. Cả hai thứ tự duyệt hợp lệ phải cho số điểm ròng bằng 0.

### 05. Đơn được duyệt dù thiếu quyết định

Tạo đơn lẻ sau hạn, trạng thái `pending`. Giáo viên gửi `PATCH /extension-requests/:id/review` với `{}`. API trả 200, trạng thái `approved` và hạn thật sự thay đổi. [DTO](../../Backend/src/modules/extensions/dto/review-extension-request.dto.ts#L7) cho bỏ qua cả hai trường. [Service](../../Backend/src/modules/extensions/extensions.service.ts#L1585) và [đường dẫn tương thích](../../Backend/src/modules/extensions/extensions.controller.ts#L166) mặc định duyệt.

Yêu cầu quyết định rõ ràng tại cả hai đường dẫn. Chấp nhận một trong hai tên trường, từ chối khi thiếu cả hai hoặc giá trị mâu thuẫn. Kỳ vọng 400 và giữ nguyên đơn, hạn, điểm, thông báo với dữ liệu sai.

### 06. Giáo viên thấy 50 mục nhưng xác nhận 51 mục

Mô phỏng 51 bài cùng hạn của một giáo viên, gửi đơn cả ngày qua API. Edge hiển thị 50 dòng trong nhóm. Bấm “Duyệt cả ngày” trả 200 với `reviewedCount=51`. Một nhóm chờ khác cũng không xuất hiện trong khu vực xét duyệt. Phân trang bảng lịch sử không tác động tới khu vực này.

[Giao diện](../../frontend/src/app/teacher/extensions/page.tsx#L75) lấy 50 dòng rồi mới nhóm. [API duyệt](../../Backend/src/modules/extensions/extensions.service.ts#L1174) lấy cả nhóm. Phân trang theo nhóm, cho xem đầy đủ các mục và tổng trước khi xác nhận. Kiểm tra 49, 50, 51 mục và trường hợp thành viên nhóm thay đổi trong khi xem. Yêu cầu tải lại nếu tập mục đã đổi.

### 07. Đơn cả ngày liên quan hai giáo viên bị kẹt

Một học viên có hai bài cùng ngày thuộc lớp của hai giáo viên. Gửi `POST /extensions/day` với `requestManualReview=true`. Mỗi giáo viên thấy một mục, cả hai cùng nhận 403 khi duyệt nhóm. Ca đối chứng một giáo viên trả 200. Admin có quyền duyệt qua API.

[Tạo đơn](../../Backend/src/modules/extensions/extensions.service.ts#L799) dùng một mã cho cả ngày. [Danh sách](../../Backend/src/modules/extensions/extensions.service.ts#L1463) chỉ trả lớp của người xem nhưng [duyệt nhóm](../../Backend/src/modules/extensions/extensions.service.ts#L1192) yêu cầu phụ trách tất cả lớp. Đề xuất giữ mã chung để tính hạn mức, chia phần duyệt theo người phụ trách và kiểm tra lại quyền ở máy chủ. Thử cả đổi giáo viên giữa lúc gửi và duyệt. Một giáo viên chỉ làm thay đổi phần đã thấy và có quyền xử lý.

## P2 — Sửa tiếp trong cùng đợt

| Mã | Kết quả tái hiện | Sửa và kiểm chứng |
| --- | --- | --- |
| 08 | Mô phỏng hạn đề nghị đã qua nhưng muộn hơn hạn gốc. [Duyệt lẻ](../../Backend/src/modules/extensions/extensions.service.ts#L1596) trả 400. [Duyệt nhóm](../../Backend/src/modules/extensions/extensions.service.ts#L1267) trả 200, mở lại bài với hạn trong quá khứ. Sau quét, sổ điểm ghi +1, −1, +1. | Dùng chung điều kiện hạn mới phải ở tương lai và muộn hơn hạn hiện tại. Nếu một mục không hợp lệ, trả danh sách mục cần xử lý trước khi ghi thay đổi. |
| 09 | Tạo mục tiêu chép chính tả với bài nháp. API trả `ACTIVE`, mục tiêu xuất hiện ở trang học viên nhưng mở bài trả 404. Sửa sang mã bài không tồn tại vẫn trả 200. | [Tạo và cập nhật mục tiêu](../../Backend/src/modules/daily-goals/daily-goals.service.ts#L244) phải kiểm tra nội dung tồn tại và [học viên mở được](../../Backend/src/modules/dictation/dictation.service.ts#L2247). Kiểm thử cả lưu trữ bài đang được giao. Tạm ngừng phạt nếu nội dung không khả dụng. |
| 10 | Ba khoản phạt mục tiêu có trong sổ học viên và danh sách admin toàn hệ thống. Lọc theo lớp của admin hoặc giáo viên đều mất cả ba. Giáo viên đúng lớp hoàn điểm nhận 403. Học viên thấy tiêu đề chung “Bài tập” và thiếu tên lớp. | Bổ sung nhánh tra lớp qua `dailyGoalId` khi [lọc](../../Backend/src/modules/penalties/penalties.service.ts#L414), [xét quyền hoàn](../../Backend/src/modules/penalties/penalties.service.ts#L563) và [hiển thị](../../Backend/src/modules/penalties/penalties.service.ts#L745). Xác minh giáo viên ngoài lớp vẫn bị từ chối. |
| 11 | Ghi danh ngày 20/12. Tạo buổi học đã kết thúc ngày 19/12 qua API. `GET /penalties/my-summary` trả `PRESENT` và có mặt 1/1. | [Tổng hợp điểm danh](../../Backend/src/modules/penalties/penalties.service.ts#L248) cần đối chiếu khoảng ghi danh trước khi cộng sĩ số và thống kê. Thử nghỉ giữa khóa, vào lại và buổi bị hủy. |
| 12 | Edge báo “Hệ thống đã khóa chức năng nộp bài mới” nhưng nút “Đã hết hạn nộp” vẫn mở xác nhận. Hạn 01h39 còn kèm chú thích 06h. Bài hết lượt vẫn có “Làm lại” từ trang điểm phạt. | Dùng quyền `canAttempt` cho [chi tiết bài](../../frontend/src/app/student/assignments/%5BstudentAssignmentId%5D/page.tsx#L241), [nhóm quá hạn](../../frontend/src/app/student/assignments/page.tsx#L518) và [thẻ phạt](../../frontend/src/app/student/penalties/page.tsx#L144). Tách “Nộp muộn”, “Hết lượt” và “Xem chi tiết”. Hiện giờ thực tế. |
| 13 | Mô phỏng 53 lớp đang học. API trả 50 và 3 ở hai trang. Edge chỉ gọi trang đầu và hiển thị 50 thẻ. | [Trang khóa học](../../frontend/src/app/student/courses/page.tsx#L87) cần phân trang hoặc tải đủ theo bộ lọc. Kiểm thử 0, 50, 53 lớp, chuyển tab và kiểm tra không trùng mã. |

## Kế hoạch thực hiện

1. **Khóa các ca lỗi bằng kiểm thử.** Dựng dữ liệu riêng cho 13 ca trên, cố định đồng hồ theo giờ Việt Nam. Dùng Jest E2E để đối chiếu dữ liệu trước và sau giao dịch. Dùng Playwright kết nối API thật cho các ca 06, 07, 12, 13 và thử cả ba vai trò.
2. **Sửa tính điểm và ghi danh trước.** Làm 01–04 cùng 09–11 vì cùng đọc lịch sử học, trạng thái nội dung và sổ điểm. Kiểm tra quét lặp, quét song song, tổng lưu trên hồ sơ, thông báo và tổng theo tháng. Tách trường hợp xử lý CBT tự nộp khỏi nộp bài muộn.
3. **Sửa duyệt gia hạn.** Làm 05–08, bắt đầu từ kiểm tra quyết định và hạn mới. Sau đó thống nhất cách phân nhóm giữa API và giao diện. Kiểm tra các đơn chờ đã tạo trước bản sửa, quyền từng giáo viên và hạn mức của học viên.
4. **Hoàn thiện giao diện và chạy lại toàn bộ kiểm thử.** Làm 12–13, thử giao diện rộng và hẹp. Chạy lại TypeScript, ESLint, build live và mock, Jest, Vitest, Playwright và quy trình 17 bước. Chỉ kết thúc khi từng ca bổ sung đạt và các luồng cũ vẫn hoạt động.
5. **Đối soát dữ liệu cũ trước khi sửa điểm.** Lập danh sách chỉ đọc các khoản trước ngày ghi danh, khoản đã được miễn, khoản phát sinh khi cấu hình 0 và chênh lệch giữa sổ điểm với hồ sơ. Chỉ kết luận khi có lịch sử cấu hình, ghi danh và thời điểm nộp đủ rõ. Mọi điều chỉnh cần giao dịch bù có lý do, chống chạy lặp và giữ lịch sử gốc. Chưa thực hiện trên dữ liệu thật.

## Cần xác nhận quy tắc thi thử

[Giờ đóng](../../Backend/src/modules/mock-exams/mock-exams.service.ts#L533) được kiểm tra lúc bắt đầu, còn [chuyển sang Reading](../../Backend/src/modules/mock-exams/mock-exams.service.ts#L632) và [giờ hết hạn từng phần](../../Backend/src/modules/exam-attempts/exam-attempts.service.ts#L776) dùng logic riêng. Cần xác định giờ đóng chỉ giới hạn vào phòng hay buộc kết thúc cả lượt thi. Đây là điểm đọc mã cần kiểm chứng thêm, chưa tính vào 13 lỗi.
