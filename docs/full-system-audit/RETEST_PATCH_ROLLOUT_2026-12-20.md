# RISE IELTS — Kiểm thử bổ sung và kế hoạch triển khai bản vá

Ngày 20/12/2026, nhánh `main`, commit `c8b9758`. **Ưu tiên ngăn giao trùng và phạt sai, đồng thời sửa tình trạng kẹt phiên.** Lần này tái hiện thêm hai lỗi P1. Cộng với [13 nhóm lỗi đã ghi nhận](AUDIT_PLAN_2026-12-20.md), danh sách cần xử lý gồm **9 P1 và 6 P2**. Mã ứng dụng vẫn giữ nguyên. Không chạy lại riêng từng ca 01–13 trong lượt bổ sung này.

## Hai lỗi mới

### 14 · P1 · Thao tác giao bài lặp tạo bài và điểm phạt trùng

**Bằng chứng.** Gửi hai lần liên tiếp cùng nội dung `POST /assignments` theo cấu trúc của trang giao bài. Cùng lớp, bài, giờ mở, hạn, múi giờ và cấu hình lượt làm. API đều trả 201. MongoDB có hai bài, hai bản ghi giao cho cùng học viên và hai thông báo. Qua hạn, bộ quét tạo **hai khoản phạt**. Trong ca khác, tám yêu cầu đồng thời rồi gửi lại một lần tạo chín bản ghi. Ca đối chứng với cùng `idempotencyKey` cho 12 yêu cầu đồng thời chỉ tạo một bài.

**Nguyên nhân.** [Frontend](../../frontend/src/lib/api/endpoints/assignments.ts#L21) không đưa khóa chống trùng vào thân yêu cầu. [Backend](../../Backend/src/modules/assignments/assignments.service.ts#L863) tìm bài đã tồn tại bằng `customQuestionGroups: []`. Với [schema hiện tại](../../Backend/src/database/schemas/assignment.schema.ts#L82), kiểm tra truy vấn sau khi Mongoose chuyển kiểu cho kết quả `$in: []`, khớp 0 bản ghi. Đối chiếu cùng điều kiện với `$size: 0` khớp 3 bản ghi thử đã tạo. Chỉ sửa câu truy vấn vẫn có thể tạo trùng khi hai yêu cầu đến cùng lúc.

**Bản vá.** Tạo khóa ổn định theo thao tác và từng lớp, giữ lại khi gửi lại sau mất mạng hoặc thử lại một phần. Dùng [chỉ mục duy nhất hiện có](../../Backend/src/database/schemas/assignment.schema.ts#L106), kiểm tra nội dung khi dùng lại khóa và trả 409 nếu khác. Sửa so sánh nhóm câu hỏi rỗng, nhóm tùy chỉnh và phạm vi PART. Với client cũ, bảo đảm hai thao tác tương đương đồng thời được xử lý nguyên tử. Không gộp hai lần giao hợp lệ khác lịch hoặc phạm vi.

**Nghiệm thu.** Hai lần gửi liên tiếp, tám lần gửi đồng thời và gửi lại sau mất phản hồi đều trả về một mã bài cho cùng thao tác. Mỗi học viên có một bản ghi, một thông báo giao và tối đa một khoản phạt cho kỳ hạn đó. Thử cùng đề giao nhiều lớp, nhiều ngày, hai phần khác nhau và bài có nhóm tùy chỉnh.

### 15 · P1 · Giao diện kẹt khi khôi phục phiên gặp 429 hoặc 503

**Bằng chứng.** Khi tải lại nhiều màn hình trên cùng IP qua Caddy, WebKit nhận 429 từ `POST /auth/refresh`. Trang chỉ còn “Đang xác thực phiên làm việc…”. Kiểm tra độc lập trên Edge bằng cách mô phỏng 429 và 503 kèm `Retry-After: 2` cho bước làm mới phiên. Cả hai chỉ gọi một lần. Với 429, sau khi bỏ mô phỏng và chờ thêm 30 giây, trang vẫn kẹt. Tải lại thủ công vào được dashboard.

**Nguyên nhân.** [Client](../../frontend/src/lib/api/client.ts#L119) trả `null` cả khi lỗi tạm thời. [AuthProvider](../../frontend/src/components/auth/auth-provider.tsx#L85) chuyển thành chưa đăng nhập. [RoleGuard](../../frontend/src/components/auth/role-guard.tsx#L36) chuyển tới đăng nhập nhưng [proxy](../../frontend/src/proxy.ts#L60) còn cookie nên đưa về cổng cũ. [API làm mới phiên](../../Backend/src/modules/auth/auth.controller.ts#L217) giới hạn 30 lần mỗi phút, có thể chạm ngưỡng khi nhiều người dùng chung mạng.

**Bản vá.** Tách lỗi tạm thời khỏi kết quả phiên thực sự không hợp lệ. Khi nhận 429, tôn trọng thời gian chờ của máy chủ. Với lỗi mạng và 5xx, thử lại có giới hạn, gộp các yêu cầu đang chờ, sau đó hiện giải thích và nút “Thử lại”. Đồng bộ hành vi cookie, proxy và giao diện khi phiên thật sự hết hạn. Giữ nguyên kiểm tra quyền truy cập trong lúc chờ.

**Nghiệm thu.** Thử 429, 503, mất mạng, hết hạn, khôi phục đồng thời ở hai tab và nhiều học viên cùng mạng. Khi mạng hồi phục phải trở lại đúng trang, không cần F5. Khi lỗi kéo dài phải có hành động khả dụng. Giữ nguyên bảo vệ phiên và giới hạn tần suất.

## Kiểm thử bổ sung đã thực hiện

### Production và dịch vụ ngoài

| Hạng mục | Bằng chứng và giới hạn |
| --- | --- |
| CI và phát hành | GitHub xác nhận [5 công việc CI](https://github.com/mhunglee20405/WEB-IELTS/actions/runs/50524544698) và [2 công việc build, triển khai VPS](https://github.com/mhunglee20405/WEB-IELTS/actions/runs/50525273288) của commit đều thành công. Chưa đối chiếu mã image đang chạy trực tiếp trên VPS. |
| Web và API | `https://riseielts.com/`, `/login`, `/api/v1/health/live`, `/ready` và `/memory` dưới cùng tiền tố health trả 200. Edge ở chiều rộng 390 px mở trang đăng nhập được. Không đăng nhập tài khoản thật, tạo dữ liệu hay chạy tải trên production. |
| SMTP | Nodemailer `verify()` với cấu hình `.env.production` trên máy nhận **EAUTH 535** từ Resend. Không gửi thư ra ngoài. Chưa biết thông tin xác thực đang dùng trên VPS có giống bản cục bộ hay không. Cần xác minh ngay tại môi trường chạy worker. |
| R2 | Kiểm tra bucket trả 200. Có 11 tệp sao lưu khác rỗng, gồm 10 ngày liên tiếp 11–20/12 vào 03:00 giờ Việt Nam. Bản mới nhất lúc 03:00:45 ngày 20/12. Kiểm tra CORS trước yêu cầu GET và PUT từ tên miền thật đều trả 204, cho phép Range và Content-Type. Đọc cấu hình CORS và vòng đời bằng API quản trị trả 403. Chưa xác nhận chính sách lưu 14 ngày. Không tải bản sao dữ liệu khách hàng, không ghi hay xóa đối tượng R2. |

### Docker và dữ liệu riêng

Build trực tiếp hai Dockerfile ở Node 22 Alpine. Dùng bản sao [Compose](../../docker-compose.prod.yml) với tên dự án, cổng loopback, dữ liệu, khóa và chứng chỉ TLS cục bộ riêng. Thay dịch vụ thư bằng Mailpit và lưu trữ bằng MinIO. Chạy MongoDB 7 replica set, Redis 7.4, API, worker, frontend, Caddy và tiến trình sao lưu. Mongo-init kết thúc mã 0. Caddy xác thực cấu hình thành công. Quy trình 17 bước đạt trên backend chạy chế độ production trong Docker.

| Ca | Kết quả |
| --- | --- |
| Quét hạn và nhắc bài | Worker tự quét mỗi phút, xử lý một bài quá hạn và ghi đúng một khoản qua nhiều lần quét. Lịch nhắc 08h được đăng ký. Kích hoạt thủ công tác vụ nhắc cho một lớp, ghi nhận một thông báo. Chưa quan sát đúng mốc 08h thật. |
| Dừng và chạy lại worker | Khi worker dừng, API readiness vẫn 200, bốn thư nằm chờ. Khi khởi động lại, cả bốn được chuyển đi. Tổng 36 thư trạng thái `sent` trùng với 36 thư trong Mailpit. Không chứng minh khả năng gửi qua Resend. |
| Lưu trữ và khôi phục | Tải tệp WAV thử qua URL ký sẵn, hoàn tất và đọc lại khớp từng byte. Tiến trình sao lưu chạy bù khi thiếu tệp, khởi động lại nhận ra tệp đã có. Hẹn riêng 12h03, tệp xuất hiện lúc 12h03m50. Khôi phục hai bản thử vào hai MongoDB riêng. Đối chiếu bản thứ hai với dữ liệu nguồn, **30 collection, 195 bản ghi, không có khác biệt**. |
| Tải đọc API | 400 yêu cầu, 50 luồng đồng thời, 8 đường dẫn của một học viên, toàn bộ trả 200. Tổng 2,91 giây, trung vị 325 ms, p95 563 ms, p99 695 ms. Lần đo cục bộ này chưa cho biết sức tải VPS hoặc hiệu năng của 50 tài khoản riêng. |
| Tranh chấp ghi | 25 yêu cầu nộp cùng khóa tạo một lần nộp, đổi đáp án dùng lại khóa trả 409. Tám đơn gia hạn đồng thời được duyệt tự động 3, từ chối 5, đúng hạn mức. Mười hai lượt quét cùng bài chỉ ghi một khoản phạt. Giao bài thiếu khóa gặp lỗi 14. |
| Thi thử | Tám lần bắt đầu đồng thời trả cùng mã lượt. Năm lần nộp Listening trả 200. Sau giờ đóng, lượt mới bị chặn 403 nhưng lượt đã vào vẫn chuyển được sang Reading. Trước giờ mở đáp án trả 403, sau giờ mở trả 200. Vào lại sau khi nộp cả hai phần trả 409. MongoDB có một lượt tham gia và hai phần, trạng thái cuối `SUBMITTED`. |
| Trình duyệt | Chrome, Edge, Firefox và WebKit ở 390 px mở dashboard, luyện thi, bài tập, điểm phạt và khóa học qua HTTPS cục bộ. Firefox kiểm tra thêm bốn trang giáo viên và ba trang admin. Không thấy tràn ngang cấp trang trong mẫu này. WebKit có cảnh báo khi chuyển trang nhanh và phát hiện lỗi 15. Chưa thử thiết bị iOS/Android thật. |

Giờ đóng thi thử hiện giới hạn **lượt vào mới**. [Backend](../../Backend/src/modules/mock-exams/mock-exams.service.ts#L522) và [nút Làm tiếp](../../frontend/src/app/student/practice/page.tsx#L535) cùng thực hiện quy tắc này. Đề xuất giữ hành vi hiện có và ghi rõ cho giáo viên. Nếu cần dừng tất cả bài đúng một giờ chung, đó là thay đổi nghiệp vụ riêng.

## Kế hoạch triển khai

**Điều kiện trước khi gộp mã.** [Workflow hiện tại](../../.github/workflows/deploy.yml#L3) tự triển khai khi CI của `main` qua. Làm trên nhánh riêng, kiểm tra image theo SHA ở staging và bổ sung bước duyệt môi trường production trước khi gộp các bản sửa. Không dùng `latest` làm mốc quay lui.

| Thứ tự | Phụ trách và phạm vi | Điều kiện chuyển bước |
| --- | --- | --- |
| 0. Chuẩn bị | Vận hành kiểm tra SMTP ngay trong worker đang chạy bằng `verify()`, đối chiếu phiên bản cấu hình, cập nhật thông tin xác thực nếu xác nhận lỗi. QA dựng lại ca 01–15 với đồng hồ Việt Nam. | Có kết quả kiểm tra SMTP tại nơi chạy thật, bản sao lưu trước phát hành, SHA cũ, cấu hình Compose và Caddy cũ. Không ghi bí mật vào log. |
| 1. Chặn phát sinh mới | Backend và frontend sửa 14, 15. Đồng thời hậu kiểm các bài có cùng lớp, đề, phạm vi và giờ mở. Dùng báo cáo chỉ đọc để nhận diện bài có nguy cơ phạt hai lần. | Các ca gửi lại, đồng thời và mất kết nối ở trên đạt. Không thay đổi điểm lịch sử ở bước này. |
| 2. Điểm và ghi danh | Backend sửa 01–04, 09–11. Tách trạng thái quá hạn khỏi giao dịch phạt. Dùng lịch sử ghi danh chung cho điểm danh và mục tiêu. Chuẩn hóa hoàn phạt theo kỳ hạn và ngày mục tiêu. | Xét cả thứ tự nộp, quét, miễn và quét lại. Sổ điểm, bộ đếm, thông báo và quyền của giáo viên cùng khớp. Mức phạt bằng 0 không tạo khoản hay nhãn phạt. |
| 3. Gia hạn và giao diện | Backend và frontend sửa 05–08, 12–13. Kiểm tra quyết định và hạn mới, phân nhóm theo giáo viên, xem đủ nhóm trước duyệt, hiển thị quyền nộp muộn và phân trang lớp. | Thử đơn cũ, nhóm 49/50/51 mục, hai giáo viên, hết lượt, 53 lớp. Số mục thay đổi bằng số mục đã xác nhận. |
| 4. Kiểm định bản phát hành | QA chạy lại các bộ hiện có, thêm 15 ca hồi quy vào CI, quy trình 17 bước, bốn trình duyệt, mô phỏng mất worker và bài thi đang diễn ra. Chạy tải trên staging với tài khoản riêng và dữ liệu gần quy mô thực tế. | Không còn lỗi P1. Không có lần ghi trùng, phạt sai, 5xx bất thường hay trang chờ vô hạn. So sánh độ trễ với bản cũ trên cùng hạ tầng. |
| 5. Phát hành | Chọn thời điểm không có thi thử và tránh sát hạn nộp. Áp dụng thay đổi DB tương thích ngược. Tạm ngừng tác vụ phạt trong lúc đổi phiên bản, cập nhật API, worker, frontend cùng SHA rồi mở lại tác vụ và chạy bù. | Kiểm tra đầu cuối qua tên miền, quyền ba vai trò, hai chu kỳ quét, hàng đợi thư và lần sao lưu 03h kế tiếp. Theo dõi lại sau 24 giờ. |

### Hai việc cần bổ sung cho quy trình vận hành

- [Readiness](../../Backend/src/modules/health/health.controller.ts#L52) chỉ kiểm tra MongoDB và Redis. Bổ sung tín hiệu worker hoạt động, lần quét thành công gần nhất, tuổi thư chờ, thư lỗi và tuổi bản sao lưu. Cảnh báo nếu quá hai chu kỳ quét chưa có tác vụ hoàn tất. Kiểm tra đường đi qua Caddy bên cạnh endpoint nội bộ.
- [Workflow](../../.github/workflows/deploy.yml#L171) quay lui image ở một số nhánh lỗi nhưng bước kiểm tra và nạp lại Caddy nằm ngoài các nhánh đó. Sao lưu cấu hình cũ trước khi chép bản mới. Nếu kiểm tra thất bại, khôi phục cả SHA lẫn Compose và Caddy rồi xác nhận lại từng dịch vụ. Diễn tập trên staging trước lần phát hành này.

### Dừng phát hành và xử lý dữ liệu

Nếu thấy giao trùng, phạt sai, thay đổi ngoài phạm vi duyệt hoặc kẹt phiên, dừng triển khai. Tạm ngừng đúng tác vụ đang ghi sai, giữ hàng đợi và nhật ký. Quay lại bộ image cùng cấu hình trước đó, kiểm tra readiness, đăng nhập, nộp bài và worker rồi mới mở lại tác vụ.

Với dữ liệu đã phát sinh, lập danh sách theo lớp, học viên, bài, kỳ hạn, lần nộp, giao dịch và lịch sử ghi danh. Không tự xóa hai bài có cùng tiêu đề. Đối chiếu tiến độ và điểm đã đạt trước khi hợp nhất. Hoàn điểm bằng giao dịch bù có lý do và khóa chống lặp. Chạy thử chỉ đọc, duyệt danh sách ảnh hưởng, sau đó kiểm tra chạy lại không thay đổi thêm. Chỉ phục hồi toàn DB trong sự cố dữ liệu riêng có phương án giữ các bài nộp sau thời điểm sao lưu.
