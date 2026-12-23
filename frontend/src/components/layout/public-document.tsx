import Link from "next/link";
import { PublicPage } from "./public-page";

type Section = { title: string; paragraphs: React.ReactNode[] };

export function PublicDocument({ title, intro, sections }: {
  title: string;
  intro: string;
  sections: Section[];
}) {
  return (
    <PublicPage>
      <main id="main-content" className="mx-auto w-full max-w-6xl px-5 py-12 text-[var(--text-primary)] sm:px-10 sm:py-20">
        <Link href="/" className="rise-link font-medium text-[var(--accent-primary)]">← Trang chủ RISE IELTS</Link>
        <h1 className="mt-8 text-4xl font-bold leading-tight tracking-tight sm:text-6xl">{title}</h1>
        <p className="mt-5 max-w-3xl text-lg leading-8">{intro}</p>
        <div className="mt-12 grid items-start gap-10 border-t border-[var(--border-subtle)] pt-8 lg:grid-cols-[17rem_1fr]">
          <nav aria-label="Mục lục" className="flex flex-col gap-3 lg:sticky lg:top-24 print:hidden">
            {sections.map((section, i) => (
              <a key={section.title} href={`#muc-${i+1}`} className="rise-link flex gap-3 text-sm leading-6">
                <span className="font-semibold text-[var(--accent-primary)]">0{i+1}</span>{section.title}
              </a>
            ))}
          </nav>
          <div className="space-y-10">
            {sections.map((section, i) => (
              <section key={section.title} id={`muc-${i+1}`} className="scroll-mt-24 space-y-4">
                <h2 className="text-2xl font-semibold leading-snug">{section.title}</h2>
                {section.paragraphs.map((p, j) => (
                  <p key={j} className="leading-7 [&_a]:underline [&_a]:underline-offset-4">{p}</p>
                ))}
              </section>
            ))}
          </div>
        </div>
      </main>
    </PublicPage>
  );
}
