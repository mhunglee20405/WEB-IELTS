import type { Metadata } from "next";
import { Be_Vietnam_Pro, Geist } from "next/font/google";
import type { ReactNode } from "react";
import { RiseLogo } from "@/components/ui/rise-logo";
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
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://riseielts.com"),
  openGraph: {
    images: [{ url: "/icons/og-image.png", width: 1200, height: 630, alt: "RISE IELTS — Rise Beyond Limits." }],
  },
  twitter: { card: "summary_large_image", images: ["/icons/og-image.png"] },
  title: "RISE IELTS — Rise Beyond Limits.",
  description:
    "RISE IELTS Learning Management System — Luyện thi IELTS Reading & Listening chuẩn quốc tế, theo dõi lộ trình Band điểm và bứt phá giới hạn.",
};

// RISE 4.0 3-theme engine (light | dark | eye): default to Light Mode (#F5F5F5) when no valid preference is saved
const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('rise-theme')||localStorage.getItem('web_ielts_theme');var resolved='light';if(t==='dark'||t==='eye'){resolved=t;}else if(t==='system'&&typeof window.matchMedia==='function'&&window.matchMedia('(prefers-color-scheme: dark)').matches){resolved='dark';}var root=document.documentElement;root.classList.toggle('dark',resolved==='dark');root.classList.toggle('eye',resolved==='eye');root.dataset.theme=resolved;root.style.colorScheme=resolved==='dark'?'dark':'light';}catch(e){}})();`;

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
        <div className="rise-print-header hidden p-[14px] print:block">
          <RiseLogo tone="black" />
        </div>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
