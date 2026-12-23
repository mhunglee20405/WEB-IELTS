import { PublicDocument } from "@/components/layout/public-document";

export const metadata = {
  title: "Điều khoản dịch vụ | RISE IELTS",
  description: "Hướng dẫn sử dụng tài khoản, học liệu, kết quả luyện tập và tính năng xuất sổ từ vựng của RISE IELTS.",
};

export default function TermsPage() {
  return <PublicDocument
    title="Điều khoản dịch vụ"
    intro="Điều khoản này áp dụng khi bạn sử dụng nền tảng học tập RISE IELTS. Thông tin về học phí, lịch học và các thỏa thuận riêng của khóa học được cung cấp khi bạn đăng ký lớp."
    sections={[
      { title: "Tài khoản và lớp học", paragraphs: [
        "Sử dụng tài khoản được cấp cho bạn và giữ kín thông tin đăng nhập. Đăng xuất sau khi học trên thiết bị dùng chung. Nếu nghi ngờ người khác truy cập tài khoản, hãy đổi mật khẩu và báo cho quản trị viên.",
      ] },
      { title: "Bài tập và kết quả", paragraphs: [
        "Bạn có thể xem lịch học, làm bài tập và theo dõi tiến độ trong các lớp mà bạn có quyền truy cập. Hãy kiểm tra thời hạn, mục tiêu và hướng dẫn của từng bài trước khi làm.",
        "Điểm và band hiển thị trên RISE phục vụ việc luyện tập và đánh giá trong lớp. Kết quả này không thay thế chứng chỉ IELTS chính thức.",
      ] },
      { title: "Sử dụng học liệu", paragraphs: [
        "Sử dụng đề thi, bài đọc, âm thanh và đáp án trong phạm vi học tập được phép. Hãy xin phép chủ sở hữu quyền trước khi phân phối lại tài liệu cho người khác. Không truy cập tài khoản, dữ liệu hoặc bài làm của người khác khi chưa được phép.",
      ] },
      { title: "Xuất sổ từ vựng", paragraphs: [
        "Bạn có thể tải CSV hoặc chọn tài khoản Google và cấp quyền để tạo bảng tính. Mỗi lần xuất tạo một bản riêng, gồm cả ghi chú cá nhân. Bạn quản lý quyền chia sẻ và việc xóa tệp trong Google Drive.",
        <>Việc sử dụng Google Sheets và Drive chịu sự điều chỉnh của <a href="https://policies.google.com/terms?hl=vi">Điều khoản dịch vụ của Google</a>. Xem <a href="/privacy">Chính sách quyền riêng tư của RISE IELTS</a> để biết dữ liệu nào được gửi đi và cách thu hồi quyền.</>,
      ] },
      { title: "Hỗ trợ trong quá trình học", paragraphs: [
        "Nếu gặp lỗi nộp bài, điểm số hoặc truy cập lớp, hãy báo cho giáo viên hoặc quản trị viên RISE IELTS qua kênh hỗ trợ của lớp. Ghi rõ tên bài và thời điểm gặp lỗi để người hỗ trợ có thể kiểm tra.",
      ] },
    ]}
  />;
}
