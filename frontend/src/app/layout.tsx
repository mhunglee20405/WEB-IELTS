import type { Metadata } from "next";
import { Be_Vietnam_Pro, Geist } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";
import { Providers } from "./providers";

const geist = Geist({
  subsets: ["latin", "vietnamese"],
  variable: "--font-geist",
  display: "swap",
});

const beVietnamPro = Be_Vietnam_Pro({
  subsets: ["latin", "vietnamese"],
  weight: ["300", "400", "500", "600", "700"],
  variable: "--font-be-vietnam",
  display: "swap",
});

export const metadata: Metadata = {
  title: "RISE IELTS — Rise Beyond Limits.",
  description:
    "RISE IELTS Learning Management System — Luyện thi IELTS Reading & Listening chuẩn quốc tế, theo dõi lộ trình Band điểm và bứt phá giới hạn.",
};

// RISE 4.0 3-theme engine (light | dark | eye): default to Light Mode (#F5F5F5) when no valid preference is saved
const THEME_INIT_SCRIPT = `(function(){try{var k='web_ielts_theme';var t=localStorage.getItem(k);var resolved='light';if(t==='dark'||t==='eye'){resolved=t;}else if(t==='system'&&typeof window.matchMedia==='function'&&window.matchMedia('(prefers-color-scheme: dark)').matches){resolved='dark';}var root=document.documentElement;root.classList.toggle('dark',resolved==='dark');root.classList.toggle('eye',resolved==='eye');root.dataset.theme=resolved;root.style.colorScheme=resolved==='dark'?'dark':'light';}catch(e){}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="vi"
      data-type="software"
      data-motion="on"
      className={`${geist.variable} ${beVietnamPro.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
