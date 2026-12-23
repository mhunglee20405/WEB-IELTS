"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowRight, BookOpen, ChevronLeft, ChevronRight } from "lucide-react";
import { useAuth } from "@/components/auth/auth-provider";
import { PublicPage } from "@/components/layout/public-page";
import styles from "../welcome.module.css";
import { getDefaultHomeForUser, sanitizeNextPath } from "@/lib/auth/roles";

export default function WelcomePage() {
  const { status, user } = useAuth();
  const router = useRouter();

  const targetHref =
    status === "authenticated" && user
      ? user.mustChangePassword
        ? "/change-password"
        : getDefaultHomeForUser(user.roles)
      : "/login";

  useEffect(() => {
    if (status === "authenticated" && user) {
      const rawNext =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("next")
          : null;
      const safeNext = sanitizeNextPath(rawNext, user.roles);
      if (user.mustChangePassword) {
        const changePwHref =
          safeNext && safeNext !== "/change-password"
            ? `/change-password?next=${encodeURIComponent(safeNext)}`
            : "/change-password";
        router.replace(changePwHref);
      } else {
        router.replace(safeNext ?? getDefaultHomeForUser(user.roles));
      }
    }
  }, [status, user, router]);

  return (
    <PublicPage dark className={styles.shell}>
      <main id="main-content">
        <section aria-labelledby="welcome-title" className={`hero ${styles.home}`} data-enter="">
          <div className={`wrap ${styles.layout}`}>
            <div>
              <h1 id="welcome-title">Luyện IELTS <br /><span>cùng lớp bạn</span></h1>
              <p className={styles.intro}>Trên RISE IELTS, bạn làm bài Reading và Listening giáo viên giao, luyện nghe chép từng câu và theo dõi tiến độ mỗi ngày.</p>
              <Link href={targetHref} className={styles.login}>
                {user ? "Vào lớp học" : "Đăng nhập"} <ArrowRight aria-hidden="true" size={20} />
              </Link>
              <div className={styles.note}>
                <h2>Ôn từ vựng trên Google Sheets</h2>
                <p>Bạn có thể cấp quyền cho RISE tạo bảng tính mới trong Google Drive của mình. Mỗi lần xuất, bảng tính chứa toàn bộ sổ từ vựng, kể cả ghi chú cá nhân. Bạn cũng có thể tải CSV mà không cần kết nối Google.</p>
                <nav aria-label="Thông tin dịch vụ">
                  <Link href="/privacy">Chính sách quyền riêng tư</Link>
                  <Link href="/terms">Điều khoản dịch vụ</Link>
                </nav>
              </div>
            </div>
            <VocabularyPreview />
          </div>
        </section>
      </main>
    </PublicPage>
  );
}

const samples = [
  { word: "estuary", type: "danh từ", meaning: "cửa sông", before: "Salt water mixes with fresh water in the ", after: "." },
  { word: "thrive", type: "động từ", meaning: "phát triển mạnh", before: "Young fish ", after: " in these sheltered waters." },
  { word: "shallow", type: "tính từ", meaning: "nông, cạn", before: "At low tide, birds feed in the ", after: " pools." },
];

function VocabularyPreview() {
  const [index, setIndex] = useState(0);
  const [show, setShow] = useState(false);
  const sample = samples[index]!;
  function move(step: number) {
    setIndex((index + step + samples.length) % samples.length);
    setShow(false);
  }
  return (
    <aside aria-label="Ôn thử từ vựng" className={styles.preview}>
      <div className={styles.strip}>
        <h2><BookOpen size={20} aria-hidden="true" /> Ôn thử từ vựng</h2>
        <span>0{index + 1} / 0{samples.length}</span>
      </div>
      <div aria-live="polite" aria-atomic="true">
        <div key={index} className={styles.word}>
          <h3 lang="en">{sample.word}</h3>
          <p>{sample.type}</p>
          <blockquote lang="en">{sample.before}<mark>{sample.word}</mark>{sample.after}</blockquote>
          <p className={styles.meaning}>{show && sample.meaning}</p>
        </div>
      </div>
      <div className={styles.controls}>
        <button type="button" onClick={() => setShow(!show)} aria-expanded={show}>{show ? "Ẩn nghĩa" : "Xem nghĩa"}</button>
        <button type="button" aria-label="Từ trước" onClick={() => move(-1)}><ChevronLeft /></button>
        <button type="button" aria-label="Từ tiếp theo" onClick={() => move(1)}><ChevronRight /></button>
      </div>
    </aside>
  );
}
