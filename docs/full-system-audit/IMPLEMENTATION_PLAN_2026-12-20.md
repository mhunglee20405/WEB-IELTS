# RISE IELTS — Kế hoạch triển khai bản vá 01–15

**Ngày lập 20/12/2026 · Mốc mã nguồn `c8b9758` · Trạng thái đề xuất, chưa triển khai**

Mục tiêu là ngăn phát sinh bài trùng, điểm sai và quyết định ngoài phạm vi giáo viên vừa xác nhận. Sau khi kiểm chứng bản sửa, đối soát dữ liệu cũ trong một đợt riêng. Phạm vi gồm **9 P1, 6 P2** trong [báo cáo 01–13](AUDIT_PLAN_2026-12-20.md) và [kiểm thử bổ sung 14–15](RETEST_PATCH_ROLLOUT_2026-12-20.md). Các số liệu thử nghiệm trong hai báo cáo là mốc đối chiếu trước sửa. Chưa có kết quả kiểm thử bản vá hay số học viên bị ảnh hưởng trên VPS.

## 1. Tổ chức và tiến độ đề xuất

D1 là ngày bắt đầu công việc. Ước tính **10–12 ngày làm việc đến khi có thể phát hành**, sau đó theo dõi tối thiểu 24 giờ. Giả định một người backend (BE), một người frontend (FE), QA và vận hành hỗ trợ theo mốc. Dự trù 18–23 ngày công nếu một người làm tuần tự. Thời gian duyệt nghiệp vụ, chờ cửa sổ thi và xử lý từng hồ sơ cũ tính riêng. Đánh giá lại cuối D2 sau khi đo dữ liệu và chạy thử triển khai.

| Mốc | BE | FE | QA, vận hành và người phụ trách nghiệp vụ | Đầu ra để chuyển bước |
|---|---|---|---|---|
| D1–2 | Tạo dữ liệu hồi quy, kiểm tra chỉ mục và hợp đồng API | Dựng ca mất mạng, phiên lỗi, nhóm 51 mục | G0 chuẩn bị môi trường, xác minh SMTP, chốt quy tắc còn mở | Có bản chạy cũ tái hiện lỗi, staging biệt lập và quy trình chặn deploy |
| D3–4 | G1 giao bài, G2 kiểm tra quyết định và hạn | G1 khóa giao theo lớp, G3 phục hồi phiên | Chạy lại 14, 15, 05, 08 qua HTTPS | Có thể thử lại an toàn, yêu cầu sai không thay đổi dữ liệu |
| D5–7 | G4 ghi danh, nội dung, G5 tính và hoàn điểm | G6 danh sách duyệt theo hợp đồng đã chốt, G7 trạng thái bài và lớp | So sánh dữ liệu trước/sau, chạy hai thứ tự nộp và quét | Các ca 01–04, 09–11 qua kiểm tra giao dịch |
| D8–9 | G6 duyệt theo phạm vi, tích hợp hoàn điểm, báo cáo đối soát | G6, G7 kết nối API thật, thử tab đang mở bản cũ | Kiểm tra quyền, hạn mức, đơn cũ, 06–07 và 12–13 | Đủ bằng chứng 15 nhóm trên nhánh tích hợp |
| D10–12 | Sửa lỗi hồi quy và khóa phiên bản | Kiểm tra bản live đa trình duyệt | G8 chạy toàn bộ kiểm thử, diễn tập quay lui, duyệt phát hành | Có quyết định phát hành hoặc hoãn kèm lý do và người xử lý |
| T đến T+24h | Theo dõi giao dịch, hỗ trợ xử lý sự cố | Theo dõi phiên và điều hướng | Vận hành phát hành, QA kiểm tra sau triển khai | Xác nhận mốc 03h, 08h và đối chiếu sau 24h |
| Sau T+24h | G9 chạy đối soát chỉ đọc | Kiểm tra lịch sử hiển thị | Nghiệp vụ duyệt từng nhóm điều chỉnh | Biên bản trước/sau, danh sách chưa đủ bằng chứng |

T là thời điểm phát hành đã duyệt. G0–G9 dưới đây là **gói công việc**, mức nghiêm trọng ghi riêng theo mã lỗi. G0 đi trước tất cả. G1, G2, G3 có thể phát triển độc lập. G5 dùng G4. G6 phụ thuộc G2 và G5. G7 có thể làm song song, nghiệm thu sau G5. G8 cần G1–G7 đạt. G9 chỉ được ghi sau khi bản mới ổn định và danh sách thay đổi đã được duyệt.

## 2. G0 — Kiểm soát rủi ro trước khi sửa

- [ ] **Vận hành** đối chiếu SHA thực chạy, digest của từng image, `IMAGE_TAG`, Compose, Caddyfile và thiết lập worker. Lưu phiên bản cấu hình trong nơi bảo mật. Không ghi bí mật hay dữ liệu học viên vào báo cáo. [Workflow hiện tại](../../.github/workflows/deploy.yml) có thể kết thúc thành công khi thiếu cấu hình SSH. Đòi bằng chứng từ chính VPS để xác nhận phiên bản.
- [ ] **Kiểm soát phát hành.** Làm việc trên nhánh tích hợp riêng, mở các PR nhỏ. Dùng PR vào `develop` hoặc bổ sung nhánh tích hợp vào [bộ lọc CI](../../.github/workflows/ci.yml). Trước khi gộp bản sửa vào `main`, đặt bước duyệt trước thao tác SSH cho cả kích hoạt tự động và thủ công. Kiểm tra lần thay đổi workflow đầu tiên trong cửa sổ có người trực. Chỉ cho phép SHA đã qua CI. Build một lần, thử chính digest đó ở staging rồi mới cho phép đưa lên VPS. Nếu SHA đổi, hủy kết quả duyệt cũ.
- [ ] **QA** dựng Compose tách dữ liệu, cổng, tên container, chứng chỉ, Redis, MongoDB 7 replica set, Mailpit và MinIO. Dùng Node 22, giờ `Asia/Ho_Chi_Minh`, tài khoản admin, hai giáo viên, học viên thuộc hai lớp và một học viên ngoài lớp. Lưu mẫu trước sửa cho từng mã, cố định đồng hồ và cho phép chạy lặp. Chỉ seed hoặc khởi tạo lại DB thử nghiệm.
- [ ] **Vận hành** kiểm tra SMTP bằng `verify()` trong môi trường worker. Mã 535 mới được xác nhận với cấu hình cục bộ. Nếu VPS cũng gặp lỗi, kiểm tra thông tin xác thực, cập nhật cấu hình sau khi xác nhận, thử lại rồi kiểm tra thư bằng hộp thư thử đã được phép. Xác nhận vòng đời backup R2 14 ngày bằng tài khoản quản trị phù hợp. Ghi riêng các mục chưa xác minh.
- [ ] **BE và vận hành** bổ sung cơ chế tạm ngừng riêng việc ghi phạt, kiểm tra ở cả API thủ công lẫn worker. [Worker](../../Backend/src/modules/jobs/processors/deadline.processor.ts#L57) xử lý tối đa 200 bài mỗi lượt rồi quét thư chờ. Khi ngừng ghi phạt vẫn phải chạy phần thư, cho phép nộp bài và lưu mốc cần xét bù. Nếu tác vụ đang ghi, chờ giao dịch kết thúc rồi mới đổi phiên bản. Thử ngừng, khởi động lại và chạy bù trên hơn 200 bài. Đây là chức năng cần làm trước khi dùng trong triển khai.
- [ ] **Trong lúc chờ vá**, đề xuất giáo viên kiểm tra danh sách trước khi gửi lại bài sau mất mạng, tránh duyệt nhóm khi chưa thấy trọn danh sách và chuyển ca nghi ngờ phạt sai cho quản trị viên đối chiếu. Không tự thay mức phạt toàn hệ thống về 0 vì lỗi 02.

### Quy tắc cần chốt cuối D2

| Tình huống | Phương án kiểm thử đề xuất | Người xác nhận |
|---|---|---|
| Vào lớp giữa ngày, rời lớp rồi vào lại | Xét buổi học tại giờ bắt đầu. Với mục tiêu ngày, chỉ tính từ ngày học trọn vẹn đầu tiên nếu ghi danh giữa ngày. Thiếu lịch sử thì đưa vào danh sách xem xét. | Phụ trách học vụ |
| Nộp tại hạn, nộp muộn và CBT tự nộp | So sánh mốc máy chủ ghi nhận với hạn hiệu lực. Thử −1 ms, đúng hạn, +1 ms. Phân biệt lượt bắt đầu muộn với đáp án đã lưu đúng giờ được chấm sau hạn. Giữ điểm phạt khi đạt muộn theo [quy tắc 4.0](../superpowers/specs/2026-12-19-rise-v4-full-21-screens-design.md#L52). | Học vụ và BE |
| Giao cùng đề hai lần, đơn gồm nhiều lớp | Chốt các trường tạo thành lần giao hợp lệ riêng. Giữ một nhóm hạn mức theo ngày, giáo viên quyết định riêng từng phần được phân công. | Chủ sản phẩm và giáo viên |
| Thi thử qua giờ đóng | Giữ hành vi đã kiểm chứng là chặn lượt vào mới, cho phép lượt đang thi tiếp tục theo đồng hồ từng phần. | Ghi nhận để kiểm thử hồi quy |

Nếu quy tắc chưa rõ, tiếp tục các gói độc lập. Hoãn phát hành phần tính điểm liên quan và không suy đoán để chỉnh lịch sử.

## 3. Danh sách công việc và tiêu chí nghiệm thu

Mỗi gói có PR kèm ca tái hiện thất bại ở phiên bản cũ và đạt sau sửa. Trên mỗi ca ghi, QA lưu mã dữ liệu thử, giờ Việt Nam, kết quả API, chênh lệch trong MongoDB, số thông báo và ảnh giao diện nếu có. Đánh dấu hoàn thành theo bằng chứng.

### G1 · BE + FE · Giao bài an toàn

- [ ] **14 · P1.** [Trang giao bài](../../frontend/src/app/teacher/assignments/new/page.tsx#L318) tạo một khóa thao tác cho từng lớp. [Client](../../frontend/src/lib/api/endpoints/assignments.ts#L21) gửi khóa qua mọi lần thử lại, giữ kết quả lớp thành công khi một lớp khác lỗi. Khi người dùng chủ động tạo đợt mới, cấp khóa mới.
- [ ] [BE](../../Backend/src/modules/assignments/assignments.service.ts#L793) kiểm tra quyền trước khi trả kết quả cũ. Lưu dấu nội dung chuẩn hóa, trả cùng ID nếu trùng, trả 409 nếu cùng khóa khác dữ liệu, kể cả nhánh tranh chấp chỉ mục. Với client cũ, so sánh đúng nhóm rỗng, nhóm tùy chỉnh, FULL/PART, lớp, đề, lịch và cấu hình. Dùng khóa duy nhất ở DB cho các yêu cầu tương đương cần chặn, tránh chỉ tìm rồi tạo. Thử cả trường hợp có và thiếu khóa đến đồng thời. Tránh gộp bài khác hạn hoặc khác phần.
- [ ] **Đạt khi** gửi hai lần, tám lần đồng thời, mất phản hồi và 12 lần cùng khóa đều tạo đúng một bài cho mỗi thao tác. Mỗi học viên có một bản giao, một thông báo và tối đa một khoản phạt mỗi kỳ. Giao hai lớp hoặc hai phần hợp lệ vẫn tạo đủ. Thử cả bản nháp, đã đóng và lưu trữ.

### G2 · BE · Kiểm tra quyết định và hạn trước khi ghi

- [ ] **05 · P1.** Bỏ mặc định duyệt tại [controller](../../Backend/src/modules/extensions/extensions.controller.ts#L159), DTO và service. Kiểm tra `PATCH /:id/review` và `POST /:id/decision` dưới cả `/extensions` và `/extension-requests`. Chấp nhận `status` hoặc `decision` hợp lệ. Thiếu, sai hoặc mâu thuẫn trả 400. Giữ nguyên hạn, điểm, trạng thái và số thông báo.
- [ ] **08 · P2.** Dùng chung quy tắc cho duyệt lẻ và [duyệt nhóm](../../Backend/src/modules/extensions/extensions.service.ts#L1267). Với bài cần gia hạn, hạn mới phải muộn hơn cả hiện tại và hạn hiệu lực. Một mục sai thì hủy toàn bộ phần đang xác nhận, trả lỗi cho mục đó. Không áp điều kiện hạn mới cho thao tác từ chối hoặc miễn mục tiêu. Kiểm tra đơn chờ cũ, hạn vừa hết lúc bấm và nhóm hỗn hợp. Không xuất hiện chuỗi cộng, hoàn rồi cộng lại.

### G3 · FE · Phục hồi phiên

- [ ] **15 · P1.** Sửa [client](../../frontend/src/lib/api/client.ts#L119), AuthProvider, RoleGuard và proxy để phân biệt hết phiên với lỗi tạm thời. Gộp yêu cầu làm mới đồng thời, tôn trọng `Retry-After`, giới hạn số lần tự thử rồi hiện nút thử lại. Giữ đường dẫn đang xem. Không mở nội dung có phân quyền khi chưa xác thực.
- [ ] **Đạt khi** 429 hoặc 503 ngắn hạn tự phục hồi, mất mạng kéo dài có lối thử lại, phiên hết hạn về đăng nhập một lần. Kiểm tra hai tab, ba vai trò, cùng IP, tải lại và chuyển trang liên tục. Không mắc vòng chuyển hướng, không nới giới hạn tần suất.

### G4 · BE · Ghi danh và điều kiện học

- [ ] **01 · P1.** Dựng các khoảng đang học từ [history, joinedAt, leftAt](../../Backend/src/database/schemas/enrollment.schema.ts#L40), dùng chung cho quét và thống kê. Tôn trọng ngày mở lớp và ngày mục tiêu có hiệu lực. Chạy quét lùi bảy ngày khi mới vào, nghỉ giữa kỳ, vào lại, sát 0h. Ngày 18–19 không phát sinh điểm cho học viên vào ngày 20. Học viên cũ đủ điều kiện vẫn được tính.
- [ ] **11 · P2.** [Tổng hợp điểm danh](../../Backend/src/modules/penalties/penalties.service.ts#L248) chỉ tính buổi hợp lệ trong khoảng ghi danh. Buổi trước khi vào, sau khi rời lớp và buổi hủy không tăng mẫu số hoặc số buổi có mặt. Thử buổi hôm trước ngày vào lớp, trường hợp 0 buổi và 2 giai đoạn ghi danh.
- [ ] **09 · P2.** [Tạo và sửa mục tiêu](../../Backend/src/modules/daily-goals/daily-goals.service.ts#L244) kiểm tra mã nội dung, trạng thái xuất bản và khả năng mở của học viên đúng lớp. Thử chép chính tả và dịch lại. Chặn bài nháp, mã không tồn tại. Nếu nội dung bị ẩn sau khi giao, cảnh báo giáo viên, ngừng phạt cho khoảng không thể làm bài và kiểm tra không phạt bù nhầm khi mở lại.

### G5 · BE + FE · Sổ điểm nhất quán

- [ ] **02 · P1.** Giữ cấu hình 0 trong [bộ quét](../../Backend/src/modules/deadlines/deadlines.service.ts#L751). Tách trạng thái quá hạn khỏi `penaltyAppliedAt`. Thử mức 0, 1, 3 cho bài thường và mục tiêu. Mức 0 vẫn báo quá hạn nếu phù hợp, không có giao dịch, nhãn hoặc thông báo cộng điểm. Đối chiếu tổng tháng và tổng trên hồ sơ.
- [ ] **03 · P1.** Dùng chung phép xét nghĩa vụ tại hạn cho [nộp bài](../../Backend/src/modules/submissions/submissions.service.ts#L496), chấm CBT và quét lịch. Khóa theo bản giao học viên và kỳ hạn hiệu lực, ánh xạ khóa cũ trước khi ghi mới. Thử nộp đạt trước quét, sau quét, đúng lúc quét, quét 12 lần song song, đã gia hạn và được hoàn thủ công. Cùng lịch sử nộp phải ra cùng số điểm. Không tính lại kỳ đã hoàn. Khi đổi hạn, chỉ xét kỳ mới nếu đủ điều kiện.
- [ ] **04 · P1.** Khi miễn mục tiêu, tra học viên, `dailyGoalId` và `targetDateVn`. Trong cùng giao dịch MongoDB, cập nhật đơn, hoàn khoản đang hiệu lực và đồng bộ tổng. Dùng [chỉ mục chống hoàn trùng](../../Backend/src/database/schemas/penalty-transaction.schema.ts#L54). Đồng bộ thao tác quét và duyệt trên một bản ghi chung hoặc kiểm tra xung đột tương đương để tránh hai giao dịch cùng đọc trạng thái cũ. Duyệt trước, sau, đồng thời hoặc duyệt lặp đều cho điểm ròng 0. Từ chối giữ nguyên khoản hợp lệ.
- [ ] **10 · P2.** [Sổ điểm](../../Backend/src/modules/penalties/penalties.service.ts#L414) xác định lớp qua bài hoặc mục tiêu. Kiểm tra cả truy vấn lọc, hoàn điểm và nhãn giao diện. Ba khoản mục tiêu phải hiện đủ cho admin và giáo viên đúng lớp. Giáo viên ngoài lớp bị từ chối. Hoàn mức 3 phải bù đủ 3, đúng một lần, hiển thị đúng mục tiêu và lớp.

### G6 · BE + FE · Duyệt nhóm đúng phạm vi

- [ ] **07 · P1.** Giữ `batchGroupId` chung, [phân phạm vi](../../Backend/src/modules/extensions/extensions.service.ts#L1192) từ lớp do người đang duyệt quản lý. Truy vấn lại quyền và trạng thái chờ lúc ghi. Mỗi giáo viên chỉ xem và thay đổi phần của mình. Quyết định người thứ nhất không làm mất phần chờ của người thứ hai. Admin có thể xem toàn nhóm. Thử cả đổi giáo viên, hai người duyệt đồng thời, một duyệt một từ chối và đơn cũ. Không nhân hạn mức theo số người duyệt.
- [ ] **06 · P1.** API phân trang theo nhóm và cung cấp trang chi tiết, tổng mục, phiên bản của tập mục được phép duyệt. [Giao diện](../../frontend/src/app/teacher/extensions/page.tsx#L75) cho xem đầy đủ trước xác nhận. Gửi lại phiên bản cùng quyết định, so khớp tập ID, trạng thái và hạn ở máy chủ trong giao dịch. Tập thay đổi trả 409 yêu cầu xem lại, mất quyền trả 403. Tab cũ thiếu phiên bản phải tải lại trước khi duyệt nhóm.
- [ ] **Đạt khi** thử nhóm 49, 50, 51 mục kèm nhóm khác ở trang sau. Số thay đổi bằng số đã xác nhận. Nếu một mục hết hạn, bị xử lý trước hay đổi người phụ trách, không ghi dở dang. Học viên thấy đúng tiến độ từng phần. Thử lại 8 đơn xin tự duyệt đồng thời với hạn mức 3, chỉ 3 đơn sử dụng được lượt.

### G7 · FE · Quyền nộp và danh sách lớp

- [ ] **12 · P2.** Dùng `canAttempt`, trạng thái mở và giờ hạn từ API ở danh sách, chi tiết bài và [thẻ điểm phạt](../../frontend/src/app/student/penalties/page.tsx#L144). Thử còn lượt, hết lượt, đã đạt, đóng, được gia hạn và nộp muộn. Chỉ hiện hành động có thể thực hiện. Cả ba màn hình phải hiển thị đúng giờ hạn thực tế, gồm ví dụ 01h39.
- [ ] **13 · P2.** [Khóa học](../../frontend/src/app/student/courses/page.tsx#L87) phân trang theo tổng và bộ lọc. Thử 0, 50, 51, 53 lớp, chuyển tab, quay lại và phản hồi chậm. Xem được đủ 53 mã duy nhất, dữ liệu cũ không ghi đè tab mới.

## 4. G8 — Kiểm định, phát hành và quay lui

### Danh sách kiểm tra trước khi duyệt

| Người xác nhận | Bằng chứng bắt buộc cho bản đề xuất |
|---|---|
| BE | Với Node 22, chạy `npm ci`, `npx tsc --noEmit`, ESLint theo CI không tự sửa, `npm test -- --ci --maxWorkers=2`, `npm run build`. DB thử riêng có replica set và Redis, chạy `npm run test:e2e -- --runInBand` sau chuẩn bị dữ liệu như CI. Kiểm tra lại OpenAPI khi đổi DTO. |
| FE | `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, build riêng mock và live, `npm run test:e2e` và Axe. CI hiện dùng Playwright mock. Bổ sung lượt chạy API thật qua Caddy trên staging, gồm desktop và 390 px, Chrome, Edge, Firefox, WebKit. Kiểm tra thiết bị iOS và Android thật nếu có, ghi rõ phần chưa chạy. |
| QA | Đủ 15 nhóm đạt, không bỏ qua test cũ. Mốc trước sửa gồm 641 Jest, 177 E2E, 348 Vitest, 4 Playwright. Chạy thêm `npm run test:workflow` trong Backend với DB dùng riêng, đạt 17 bước. Thử thi thử qua giờ đóng, mở đáp án, nộp đồng thời, âm thanh và khôi phục phiên. |
| QA + vận hành | Đo 3 lượt trước/sau trên cùng staging, 400 yêu cầu đọc, 50 luồng, 8 tuyến, sau đó chạy thêm 50 tài khoản riêng. Không có 5xx ngoài lỗi chủ động mô phỏng, không ghi trùng. Đề xuất điều tra và hoãn duyệt nếu trung vị p95 tăng trên 20% so với mốc cùng môi trường. 563 ms ở máy local trước đây chỉ để tham khảo. |
| Vận hành | Thử worker ngừng và phục hồi, thư chờ được gửi đủ một lần. Bổ sung thời điểm quét thành công gần nhất, số tác vụ lỗi, tuổi thư chờ và tuổi backup. Kiểm tra [readiness](../../Backend/src/modules/health/health.controller.ts#L52) cùng tín hiệu worker độc lập. Thử lỗi cấu hình Caddy, lỗi API, lỗi frontend, hỏng worker và diễn tập quay lui. |
| Chủ sản phẩm | Chốt các quy tắc mục 2, ký nhận danh sách kiểm thử và cửa sổ triển khai. Hoãn nếu còn P1, sai dữ liệu, thiếu backup, chưa diễn tập quay lui hoặc kết quả chưa khớp SHA. Nếu có P2 chưa đạt, ghi cụ thể phạm vi tách ra và duyệt lại kế hoạch trước khi phát hành. |

### Thay đổi dữ liệu và khả năng tương thích

1. Kiểm tra chỉ mục thực trên MongoDB. [Khởi động ứng dụng](../../Backend/src/database/database.module.ts#L60) có thể chỉ ghi cảnh báo khi tạo chỉ mục lỗi. Xác minh chỉ mục khóa giao bài, cặp bài–học viên, khóa giao dịch phạt và liên kết hoàn điểm tồn tại đúng điều kiện duy nhất. Kiểm tra dữ liệu xung đột trước khi thêm chỉ mục.
2. Nếu cần thêm dấu nội dung hoặc khóa mới, chỉ thêm trường tùy chọn và chỉ mục áp dụng cho bản ghi có trường đó. Kiểm tra dữ liệu cũ không có trường mới. Không xóa trường, đổi nghĩa khóa hoặc ép điền lại toàn bộ dữ liệu trong đợt phát hành.
3. Thử FE cũ với API mới, tab cũ sau deploy, worker cũ đọc bản ghi mới và quay lại image cũ. Khi client không đủ dữ liệu xác nhận nhóm, từ chối thay đổi và hướng dẫn tải lại. Nếu worker cũ có thể phạt lại dữ liệu mới, giữ tác vụ đó tạm dừng khi quay lui.

### Trình tự trong cửa sổ phát hành

| Mốc đề xuất | Thao tác | Điều kiện tiếp tục |
|---|---|---|
| T−24h | Chọn giờ không trùng thi, sát hạn nộp, sao lưu hoặc nhắc bài. Chốt SHA đã thử, người trực và người quyết định dừng. | Không có phiên thi bị ảnh hưởng. Vận hành có sẵn image cũ và cấu hình trước sửa. |
| T−60 phút | Chụp mốc số bài, khoản phạt, đơn chờ, thư chờ, thời điểm quét. Tạo backup trước phát hành, xác minh tệp và khả năng khôi phục vào DB riêng theo quyền được cấp. | Ghi mã backup, giờ và kết quả kiểm chứng. Chưa khôi phục được thì hoãn. |
| T−15 phút | Tải image theo digest. Kiểm tra cấu hình tại thư mục tạm, lưu Compose và Caddyfile cũ trước khi thay thế. Tạm dừng ghi phạt theo cơ chế đã thử, ghi mốc chạy bù. | Hết giao dịch đang xử lý, hàng đợi còn nguyên. Nếu cơ chế mới chưa có ở bản cũ, cô lập worker cũ và chặn tuyến quét thủ công trong lúc chuyển, đo thư tồn. |
| T | Áp dụng chỉ mục tương thích. Cập nhật API, worker ở chế độ tạm ngừng phạt, frontend và db-backup đúng phiên bản. Kiểm tra rồi nạp Caddy. | API ready và trang login đáp ứng trong 60 giây mỗi phép kiểm tra. Tên miền thật, phiên bản container và tín hiệu worker đều đúng. |
| T+5 đến 15 phút | Kiểm tra ba vai trò bằng tài khoản thử được phép. Kiểm tra đường dẫn, phiên, danh sách bài, sổ điểm và đơn chờ. Mở lại tác vụ, chạy bù có giới hạn và so số liệu sau ít nhất hai chu kỳ. | Không có thay đổi ngoài dự kiến, không còn đợt tồn chưa giải thích. Chỉ lúc này lưu phiên bản thành công. |
| T+30 phút, +2h, +24h | Kiểm tra 5xx, 429, thời gian chờ, giao dịch trùng, hoàn điểm, thư chờ và tiến độ quét. Xác minh bản sao lưu 03h và tác vụ nhắc 08h lần kế tiếp theo giờ Việt Nam. | Ghi số liệu từng mốc. Giữ bản cũ đến khi nghiệm thu xong, tránh dọn image cần thiết để quay lui. |

### Dừng và quay lui

- **Dừng ngay** nếu tái hiện một trường hợp giao trùng, ghi phạt sai, duyệt ngoài phạm vi, kẹt phiên kéo dài, lỗi nạp Caddy hoặc không qua kiểm tra sẵn sàng. Khi đã bật quét, nếu hai chu kỳ liên tiếp không ghi nhận thành công, kiểm tra ngay worker và hàng đợi. Không kết luận hệ thống bình thường chỉ từ HTTP 200.
- **Vận hành** ngừng phần ghi sai, lưu mốc thời gian và các mã giao dịch. Khôi phục Compose, Caddyfile, phiên bản cấu hình và bộ image theo digest trước đợt phát hành. Kiểm tra lại Caddy, API, đăng nhập, nộp bài, quét và thư. Nếu bản cũ vẫn có lỗi nghiệp vụ, tiếp tục cô lập chức năng liên quan đến khi đối chiếu xong. Không tự khôi phục toàn DB khi quay lui ứng dụng.
- **QA và BE** đối chiếu các lần ghi trong cửa sổ sự cố, giữ các bài nộp hợp lệ, chạy lại ca đã gây lỗi trên staging và yêu cầu duyệt lại trước lần phát hành tiếp theo. Ghi thời gian khôi phục thực tế.

## 5. G9 — Đối soát và xử lý lịch sử

1. **Chỉ đọc.** Xuất danh sách theo mã lớp, học viên, bài, mục tiêu, ngày Việt Nam, lần nộp, hạn gốc và hiệu lực, quyết định miễn, lịch sử ghi danh, cấu hình áp dụng, giao dịch gốc và khoản đã hoàn. Nhóm riêng bài nghi trùng, khoản trước ghi danh, khoản mức 0, khoản đã miễn, đơn có hạn bất thường, chênh lệch sổ điểm với hồ sơ. Thiếu lịch sử thì chuyển kiểm tra thủ công.
2. **Chạy thử.** Tổng hợp số học viên, số giao dịch và chênh lệch điểm theo lớp và tháng. Kiểm tra cả hai bài nghi trùng có tiến độ hay kết quả thi không. Không xóa bài theo tiêu đề, tự thu thêm điểm cũ hoặc sửa hạn cũ dựa trên suy đoán.
3. **Duyệt và áp dụng riêng.** Học vụ duyệt danh sách có mã đợt. BE kiểm tra lại phiên bản từng hồ sơ trước khi ghi. Bắt đầu với một lớp được duyệt, dùng giao dịch bù liên kết bản gốc, ghi người thực hiện, lý do và khóa chống lặp. Nếu hồ sơ đã đổi, bỏ qua và đưa lại vào danh sách duyệt. Dừng khi có sai lệch.
4. **Nghiệm thu.** Chạy lại cùng tập hồ sơ phải phát sinh 0 thay đổi mới. Tổng sổ điểm, tổng tháng, hồ sơ và giao diện ba vai trò khớp. Lưu biên bản số đã điều chỉnh, số chưa rõ và phương án bù ngược nếu điều chỉnh nhầm.

## 6. Mẫu báo cáo sau mỗi mốc

| Mốc / SHA | Mã đã đạt / tổng | Lỗi còn mở và mức độ | Chênh lệch dữ liệu | Link bằng chứng | Quyết định và người phụ trách |
|---|---|---|---|---|---|
| D2 | Chờ tái hiện | Chờ kiểm tra | Chưa đo | — | — |
| D4 / D7 / D9 | Chờ bản sửa | — | — | — | — |
| Trước phát hành | Chờ kiểm định | — | — | — | — |
| T+30 phút / 2h / 24h | Chưa triển khai | — | — | — | — |
| Đối soát lịch sử | Chưa thực hiện | — | — | — | — |
