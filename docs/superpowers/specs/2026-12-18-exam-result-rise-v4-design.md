# Trang Kết Quả Bài Thi CBT — RISE Brand Identity 4.0 (Approach 1)

## 1. Mục tiêu & Ngữ cảnh (Intent & Why)

Đồng bộ trang kết quả phòng thi CBT `/student/exam/[attemptId]/result` với bản thiết kế đề xuất `docs/superpowers/plans/RISE IELTS demo trang kết quả bài thi - Trang kết quả bài thi (đề xuất).html` theo đúng hệ nhận diện **RISE Brand Identity** (Sáng 85 · Đen 10 · Iris 5, góc vát chéo dưới-phải `32px / 16px / 8px / 6px`) đã định nghĩa trong `frontend/src/app/globals.css`, đồng thời cung cấp cho học viên chẩn đoán trực quan sau mỗi lượt nộp bài (cả khi **Đã đạt** lẫn **Chưa đạt**) mà không thay đổi quy tắc chấm điểm hay làm rò rỉ đáp án khi chưa đạt.

## 2. Goals, Non-Goals & Anti-Goals

- **Goals:**
  - Triển khai đầy đủ 6 khối giao diện của bản Demo trên `/student/exam/[attemptId]/result`:
    1. Header ngữ cảnh (`BÀI TẬP` hoặc `LUYỆN THI IELTS › {testTitle} › LẦN {attemptNumber}`, tiêu đề `28px`, dòng meta thời gian nộp & lần làm).
    2. Hero 2 cột (`3 : 2`): **Thẻ Điểm Tối** (`#17161C`, vát `32px`, dải chéo Iris `#5538EE`, số lớn `Band` cho `FULL` hoặc `{correct}/{total} câu đúng` cho `PART`/Quiz, 3 cột thống kê chân thẻ + `<RiseLogo />` + tên học viên) và **Thẻ Hành động & Khoảng cách chuẩn** (chip đạt/chưa đạt, dòng khoảng cách câu cần đạt, thanh tiến độ có vạch mốc chuẩn `#5538EE`, so sánh `Hơn lần trước`, 1 nút CTA chính theo ngữ cảnh, bảng `facts` hạn nộp / cảnh báo sắp hết hạn / link `Xin gia hạn` / trạng thái mở khóa Đáp án & Bài dịch).
    3. Phân tích 2 cột (`3 : 2`): **`Theo dạng câu hỏi`** (nhãn chuẩn tiếng Anh cho 15 dạng IELTS) và **`Theo từng passage` / `Theo từng section`** (kèm phạm vi `Câu start–end`).
    4. Ma trận **`Từng câu`** (`40×40`, vát `6px`) nhóm theo từng Passage/Section với 3 trạng thái `✓ Đúng`, `✕ Sai`, `– Bỏ trống` (click nhảy `#q-{n}` khi đã mở khóa; hiển thị tĩnh không lộ đáp án khi đang khóa).
    5. Khu vực **`Đáp án và transcript`** 2 cột (`11fr : 9fr`) cho đề `LISTENING` khi đã mở khóa: cột trái danh sách câu (lọc `Tất cả` / `Chỉ câu sai`, nút `▸ Nghe lại đoạn này`), cột phải `sticky` gồm thanh phát audio bảo mật (`−5s`, `▶/II`, `+5s`, thanh tua qua signed URL) gắn liền với khung Transcript (hỗ trợ mốc `[mm:ss]` / `[Q12]...[/Q12]` và fallback mượt cho văn bản thuần).
    6. Khu vực **`Đáp án và giải thích`** phẳng chuẩn RISE cho `READING` / `VOCABULARY` / `GRAMMAR`, kết hợp khung **Đọc lại Passage & Sổ từ vựng theo ngữ cảnh** (giữ nguyên menu bôi đen chồng lớp `Highlight -> Note -> Đánh dấu từ`, bấm `"Xem trong bài đọc"` ở câu hỏi tự chuyển đúng Passage và cuộn tới đoạn văn).
  - Mở rộng an toàn, tương thích ngược `GET /exam-attempts/:id/result` (Backend + Zod Schema + Mock API) để bổ sung `attemptNumber`, `previousCorrectCount`, `questionCells` (chỉ trạng thái đúng/sai/trống), `partBreakdown[].questionNumberRange` và `assignmentInfo`.
- **Non-Goals (ngoài phạm vi Hướng 1):**
  - Không thêm chế độ phòng thi `retryWrongOnly` (giữ sẵn câu đúng trong phòng thi).
  - Không thay đổi công thức chấm điểm `passScore` / `targetScorePercent` hay bảng `estimateBandFromPercent` hiện tại của hệ thống.
  - Không thay đổi trang xem lại bài tập legacy `/student/assignments/[studentAssignmentId]/review`.
- **Anti-Goals:**
  - Tuyệt đối không trả `correctAnswer`, `acceptedAnswers`, hay `explanation` trong `GET /exam-attempts/:id/result` khi `answerReviewAvailable === false`.
  - Không mở lại bất kỳ form nhập từ vựng thủ công nào (mọi thao tác thêm từ vào Sổ từ vựng chỉ đi qua bôi đen `Đánh dấu từ` trên Passage hoặc lưu từ danh sách từ vựng bài đọc của giáo viên).
  - Không phá vỡ các `data-testid` và hành vi đã kiểm định (`result-score-percent`, `result-translate-cta`, `answer-review-locked-box`, `answer-review-list`, F-15 lọc `PART`, F-17 giới hạn 1 lần auto-retry audio lỗi, F-20 định dạng `NOT GIVEN` & `acceptedAnswers[0]`).

## 3. Các hướng tiếp cận đã cân nhắc (Approaches)

1. **Hướng 1 (Được chọn) — Nâng cấp toàn diện UI Result + Mở rộng read-only `ExamResultResponse`:** Bổ sung các trường tổng hợp không nhạy cảm vào `buildResultPayload` (Backend + Mock + Zod) và tái cấu trúc UI trang Result thành các component RISE 4.0 chuyên biệt. Đạt 100% bố cục và chiều sâu dữ liệu của Demo ở cả trạng thái Đạt & Chưa đạt mà không ảnh hưởng logic phòng thi hay chấm điểm.
2. **Hướng 2 — Full Feature Parity (kèm `retryWrongOnly` + đổi bảng Band 40 câu + trang Review bài tập v1):** Thay đổi sâu vào luồng tạo lượt thi và tiêu chí qua bài toàn hệ thống; rủi ro hồi quy cao, tách sang giai đoạn sau nếu cần.
3. **Hướng 3 — Pure Frontend Restyle:** Không sửa Backend nên mất hoàn toàn ma trận `Từng câu 40×40` khi chưa đạt, mất số lần làm, so sánh tiến bộ và thông tin hạn nộp/gia hạn. Loại bỏ.

## 4. Thiết kế chi tiết Contract & Component

### 4.1 Mở rộng `ExamResultResponse` (Additive, Backward-Compatible)

- `attemptNumber?: number` — Thứ tự lần nộp (1-based) của học viên trên cùng `studentAssignmentId` (nếu là bài tập giao) hoặc cùng `{ testId, mode, partId }` (nếu luyện tự do). Mặc định `1`.
- `previousCorrectCount?: number | null` — Số câu đúng của lần nộp liền trước trong cùng phạm vi (`null` nếu là lần đầu).
- `partBreakdown[].questionNumberRange?: { start: number; end: number }` — Phạm vi số thứ tự câu hỏi của từng Passage/Section.
- `questionCells?: Array<{ questionId: string; questionNumber: number; partId: string; partNumber: number; questionType: ExamQuestionType; status: "correct" | "wrong" | "blank" }>` — Trạng thái từng câu trong phạm vi bài làm. Câu chưa trả lời (`null`, `""`, `[]`, hoặc mảng chỉ chứa chuỗi rỗng) mang `status: "blank"`.
- `assignmentInfo?: { assignmentId: string; studentAssignmentId: string; effectiveDeadlineAt: string | null; allowRetake: boolean; maxAttempts: number | null; attemptsCount: number; canRetake: boolean } | null` — Metadata bài tập giao liên kết để tính hạn nộp, cảnh báo sắp hết hạn (`<= 24h`), link `/student/extensions?studentAssignmentId=...`, và điều kiện hiển thị CTA làm lại.
- Trong `collectTargetQuestions()` (Backend) và `finalizeMockAttemptSubmission()` (Mock): khi `q.options` rỗng, kế thừa `group.sharedOptions` để câu `MATCHING_*` trong `getReview()` hiển thị đầy đủ nhãn phương án (`v  A hobby moves to the city`).

### 4.2 Cấu trúc Component Frontend

- `frontend/src/components/exam/result/exam-result-hero.tsx`: Header ngữ cảnh + Thẻ Điểm Tối (`32px` chamfer, Iris diagonal slash, `<RiseLogo tone="light" />`, đọc tên học viên qua `useContext(AuthContext)` để an toàn trong unit test cô lập) + Thẻ Hành động & Thanh mốc chuẩn.
- `frontend/src/components/exam/result/exam-result-breakdowns.tsx`: Khối 2 cột `Theo dạng câu hỏi` & `Theo từng passage/section` + Khối ma trận `Từng câu` (`40×40`, `6px` chamfer) kèm hộp thông báo khóa `data-testid="answer-review-locked-box"` khi `!answerReviewAvailable`.
- `frontend/src/components/exam/result/exam-listening-review-split.tsx`: Khối 2 cột `11fr : 9fr` cho `LISTENING` với bộ lọc `Tất cả / Chỉ câu sai`, sticky audio bar (`−5s`, `▶/II`, `+5s`, seek range với `mediaApi.getAudioPlayback` + giới hạn 1 lần auto-retry) và khung Transcript (hỗ trợ parser `[mm:ss]` / `[Q12]...[/Q12]` + fallback plain text).
- `frontend/src/app/student/exam/[attemptId]/result/page.tsx`: Kết nối các component trên, giữ nguyên khung **Đọc lại bài & Sổ tay từ vựng theo ngữ cảnh** (đồng bộ sang card vát góc `16px` RISE) và danh sách `Đáp án và giải thích` phẳng cho Reading/Quiz với nút `"Xem trong bài đọc"` chuyển đúng Passage và cuộn mượt tới văn bản.
