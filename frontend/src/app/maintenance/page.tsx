import { StatusPage } from "@/components/layout/status-page";

export const metadata = {
  title: "Bảo trì hệ thống | RISE IELTS",
  robots: { index: false },
};

export default function MaintenancePage() {
  return (
    <StatusPage
      title="Hệ thống đang bảo trì"
      message="Bạn vui lòng quay lại sau. Cảm ơn bạn đã kiên nhẫn chờ đợi."
    />
  );
}
