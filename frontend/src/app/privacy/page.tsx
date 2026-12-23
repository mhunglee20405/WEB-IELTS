import { PublicDocument } from "@/components/layout/public-document";

export const metadata = {
  title: "Chính sách quyền riêng tư | RISE IELTS",
  description: "Cách RISE IELTS xử lý dữ liệu học tập và quyền truy cập Google khi bạn xuất sổ từ vựng.",
};

export default function PrivacyPage() {
  return <PublicDocument
    title="Chính sách quyền riêng tư"
    intro="Bạn có thể học trên RISE IELTS mà không cần kết nối Google. Chỉ khi bạn chọn xuất sổ từ vựng sang Google Sheets, RISE mới yêu cầu quyền tạo bảng tính."
    sections={[
      { title: "Thông tin học tập", paragraphs: [
        "RISE IELTS dùng họ tên, email, số điện thoại nếu có và thông tin lớp học để quản lý tài khoản, phân quyền và giao bài. Hệ thống lưu câu trả lời, điểm, tiến độ, thời gian học và sổ từ vựng để bạn có thể tiếp tục học và xem lại kết quả.",
        "Giáo viên phụ trách lớp và quản trị viên có thể xem thông tin học tập theo quyền được cấp để theo dõi tiến độ, quản lý lớp và hỗ trợ bạn.",
      ] },
      { title: "Quyền truy cập Google", paragraphs: [
        "Trang Sổ từ vựng tải thư viện đăng nhập của Google để bạn có thể chọn tài khoản. Khi bạn bấm Tạo Google Sheets, Google xử lý việc đăng nhập và xin phép bạn. RISE không nhận mật khẩu Google.",
        "Quyền drive.file cho phép ứng dụng tạo và quản lý những tệp do ứng dụng tạo hoặc được bạn cho phép truy cập. Tính năng xuất của RISE chỉ tạo bảng tính mới, không quét Drive hay đọc nội dung các tệp khác.",
        "Trình duyệt dùng mã truy cập tạm thời để gửi yêu cầu tạo bảng tính tới Google Sheets. RISE dùng mã bảng tính Google trả về để hiển thị liên kết mở tệp. RISE không lưu các mã này vào hồ sơ học viên, không dùng chúng cho quảng cáo và không tự động đồng bộ về sau.",
      ] },
      { title: "Nội dung gửi sang Google", paragraphs: [
        "Mỗi lần xuất, trình duyệt gửi trực tiếp cho Google toàn bộ sổ từ vựng, kể cả các từ nằm ngoài bộ lọc đang xem. Dữ liệu gồm từ vựng, từ loại, phiên âm, nghĩa, câu ngữ cảnh, ghi chú cá nhân, cách diễn đạt khác, tên bài đọc, ngày lưu và trạng thái học.",
        "Bảng tính nằm trong Drive của tài khoản Google bạn chọn. RISE không tự chia sẻ tệp với giáo viên hoặc quản trị viên. Hãy kiểm tra tài khoản và nội dung ghi chú trước khi xuất. Nếu bạn muốn giữ dữ liệu trên thiết bị, hãy chọn Tải CSV.",
        <>Google xử lý dữ liệu trên dịch vụ của mình theo <a href="https://policies.google.com/privacy?hl=vi">Chính sách quyền riêng tư của Google</a>. Việc sử dụng dữ liệu từ Google API của RISE tuân theo <a href="https://developers.google.com/terms/api-services-user-data-policy">chính sách dữ liệu người dùng của Google API</a>, bao gồm yêu cầu về giới hạn sử dụng.</>,
      ] },
      { title: "Lưu trữ và thu hồi quyền", paragraphs: [
        "RISE lưu thông tin học tập để duy trì tài khoản, lịch sử làm bài và báo cáo lớp. Bạn có thể sửa hoặc xóa từng từ trong sổ. Các thay đổi trên RISE không làm thay đổi tệp đã xuất. Để xóa bảng tính, hãy xóa tệp trong Google Drive của bạn.",
        <>Bạn có thể ngắt kết nối RISE IELTS tại <a href="https://myaccount.google.com/connections">trang quản lý kết nối của tài khoản Google</a>. Thu hồi quyền không xóa các bảng tính đã tạo hay dữ liệu học tập trên RISE.</>,
      ] },
      { title: "Liên hệ về dữ liệu", paragraphs: [
        "Để đề nghị xem, sửa hoặc xóa dữ liệu tài khoản, hãy liên hệ quản trị viên RISE IELTS qua kênh hỗ trợ của lớp hoặc nhờ giáo viên chuyển yêu cầu. Nêu tài khoản và dữ liệu cần xử lý. Không gửi mật khẩu hoặc mã xác thực.",
      ] },
    ]}
  />;
}
