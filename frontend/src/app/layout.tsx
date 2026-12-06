import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: "RISE IELTS — Rise Beyond Limits.",
  description:
    "RISE IELTS Learning Management System — Luyện thi IELTS Reading & Listening chuẩn quốc tế, theo dõi lộ trình Band điểm và bứt phá giới hạn.",
};

// Brand Identity 2.0 (LMS ratio: Sáng 85 · Đen 10 · Iris 5): default to Light Mode (#F5F5F5) when no preference is saved
const THEME_INIT_SCRIPT = `(function(){try{var k='web_ielts_theme';var t=localStorage.getItem(k);var d=t==='dark'||(t==='system'&&typeof window.matchMedia==='function'&&window.matchMedia('(prefers-color-scheme: dark)').matches);var r=document.documentElement;if(d){r.classList.add('dark');r.style.colorScheme='dark';}else{r.classList.remove('dark');r.style.colorScheme='light';}}catch(e){}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi" data-type="software" data-motion="on" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@300;400;500;600;700&display=swap"
          rel="stylesheet"
        />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
