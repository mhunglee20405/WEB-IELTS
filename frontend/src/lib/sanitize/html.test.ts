import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { ExamQuestionGroupRenderer } from "@/components/exam/question-renderer-v2";
import { ListeningExamView } from "@/components/exam/listening-exam-view";
import {
  isHttpsUrl,
  isSafeExternalUrl,
  isSafeMediaOrDiagramUrl,
  safeSetHtml,
  sanitizeHtml,
} from "./html";

describe("HTML sanitization & URL validation", () => {
  it("strips scripts, event handlers, data/aria attributes, and keeps safe reading markup", async () => {
    const dirty =
      '<p data-track="1" aria-label="hidden">Hello <strong>IELTS</strong></p><script>alert(1)</script><img src="x" onerror="alert(2)">';
    const clean = await sanitizeHtml(dirty, "richText");

    expect(clean).toContain("<p>");
    expect(clean).toContain("<strong>IELTS</strong>");
    expect(clean).not.toContain("<script");
    expect(clean).not.toContain("alert(");
    expect(clean).not.toContain("onerror");
    expect(clean).not.toContain("data-track");
    expect(clean).not.toContain("aria-label");
  });

  it("preserves safe diagram <img> tags and alignment styles while stripping Base64 data URIs", async () => {
    const dirty =
      '<figure class="image"><img src="https://cdn.example.com/map.png" alt="Museum floorplan" width="420" height="280" style="display: block; margin-left: auto; margin-right: auto;" /><figcaption>Level 1</figcaption></figure>' +
      '<img src="/api/v1/media/images/stream/abc-map.webp" alt="Uploaded chart" />' +
      '<img src="data:image/png;base64,iVBORw0KGgo=" alt="Inline base64 blocked" />';
    const clean = await sanitizeHtml(dirty, "richText");

    expect(clean).toContain('src="https://cdn.example.com/map.png"');
    expect(clean).toContain('alt="Museum floorplan"');
    expect(clean).toContain('width="420"');
    expect(clean).toContain('src="/api/v1/media/images/stream/abc-map.webp"');
    expect(clean).not.toContain("data:image/png;base64");
  });

  it("delegates to native Element.prototype.setHTML when available", async () => {
    const host = document.createElement("div");
    const mockSetHTML = vi.fn();
    Object.defineProperty(Element.prototype, "setHTML", {
      configurable: true,
      writable: true,
      value: mockSetHTML,
    });

    try {
      await safeSetHtml(host, "<p>Passage</p><script>bad()</script>", "richText");
      expect(mockSetHTML).toHaveBeenCalledTimes(1);
      expect(mockSetHTML.mock.calls[0]?.[0]).toBe("<p>Passage</p><script>bad()</script>");
      expect(mockSetHTML.mock.calls[0]?.[1]).toMatchObject({
        sanitizer: {
          elements: expect.arrayContaining(["p", "strong"]),
          attributes: expect.arrayContaining(["class", "style"]),
        },
      });
    } finally {
      delete (Element.prototype as unknown as Record<string, unknown>).setHTML;
    }
  });

  it("inserts sanitized HTML via DOMPurify fallback when native setHTML is unavailable", async () => {
    const host = document.createElement("div");
    await safeSetHtml(host, '<p onclick="evil()">Academic <em>Text</em></p><script>evil()</script>');
    expect(host.innerHTML).toBe("<p>Academic <em>Text</em></p>");
  });

  it("allows only http/https URLs for general external URLs and HTTPS-only for Meet links", () => {
    expect(isSafeExternalUrl("https://meet.google.com/abc-defg-hij")).toBe(true);
    expect(isSafeExternalUrl("http://localhost:3000/lesson")).toBe(true);
    expect(isSafeExternalUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeExternalUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(isSafeExternalUrl("not a url")).toBe(false);

    expect(isHttpsUrl("https://meet.google.com/abc-defg-hij")).toBe(true);
    expect(isHttpsUrl("http://meet.google.com/abc-defg-hij")).toBe(false);
    expect(isHttpsUrl("javascript:alert(1)")).toBe(false);
  });

  it("strips disallowed img sources and dangerous CSS on a detached template BEFORE mutating live element", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);

    const observedAddedImages: string[] = [];
    const observer = new MutationObserver((records) => {
      for (const rec of records) {
        rec.addedNodes.forEach((node) => {
          if (node instanceof Element) {
            if (node.tagName === "IMG") {
              observedAddedImages.push(node.getAttribute("src") ?? "");
            }
            node.querySelectorAll("img").forEach((img) => {
              observedAddedImages.push(img.getAttribute("src") ?? "");
            });
          }
        });
      }
    });
    observer.observe(host, { childList: true, subtree: true });

    try {
      await safeSetHtml(
        host,
        '<div style="position: fixed; top: 0; background-image: url(https://evil.example/track.png); font-weight: bold">' +
          '<img src="data:image/png;base64,AAA" alt="bad" />' +
          '<img src="/api/v1/media/images/stream/ok.png" alt="good" />' +
          "</div>",
        "richText",
      );

      expect(observedAddedImages).toEqual(["/api/v1/media/images/stream/ok.png"]);
      const styledDiv = host.querySelector("div");
      const inlineStyle = styledDiv?.getAttribute("style") ?? "";
      expect(inlineStyle).not.toMatch(/position\s*:\s*fixed/i);
      expect(inlineStyle).not.toMatch(/url\s*\(/i);
      expect(inlineStyle).toContain("font-weight: bold");
    } finally {
      observer.disconnect();
      host.remove();
    }
  });

  it("honors shouldAbort cancellation callback in safeSetHtml so stale renders do not overwrite newer HTML", async () => {
    const host = document.createElement("div");
    host.innerHTML = "<p>Newer content</p>";

    await safeSetHtml(host, "<p>Stale content</p>", "richText", () => true);
    expect(host.innerHTML).toBe("<p>Newer content</p>");
  });

  it("accepts relative backend media and safe diagram URLs via isSafeMediaOrDiagramUrl and renders relative diagrams in exam views", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "/api/v1");

    expect(isSafeMediaOrDiagramUrl("/api/v1/media/images/stream/diagram-01.png")).toBe(true);
    expect(isSafeMediaOrDiagramUrl("/images/cambridge-floorplan.webp")).toBe(true);
    expect(isSafeMediaOrDiagramUrl("https://cdn.example.com/diagram.png")).toBe(true);
    expect(isSafeMediaOrDiagramUrl("http://localhost:3001/api/v1/media/images/stream/diagram.png")).toBe(true);
    expect(isSafeMediaOrDiagramUrl("//evil.example.com/diagram.png")).toBe(false);
    expect(isSafeMediaOrDiagramUrl("http://evil.example.com/diagram.png")).toBe(false);
    expect(isSafeMediaOrDiagramUrl("javascript:alert(1)")).toBe(false);

    const group = {
      id: "grp-diag-1",
      partId: "part-1",
      groupNumber: 1,
      title: "Library Floorplan",
      instructionHtml: "<p>Label the map below.</p>",
      questionType: "DIAGRAM_LABEL_COMPLETION" as const,
      questionNumberStart: 1,
      questionNumberEnd: 1,
      diagramImageUrl: "/api/v1/media/images/stream/library-map.png",
      questions: [
        {
          id: "q-1",
          groupId: "grp-diag-1",
          questionNumber: 1,
          prompt: "Main entrance",
          questionType: "DIAGRAM_LABEL_COMPLETION" as const,
          options: [
            { key: "A", text: "A" },
            { key: "B", text: "B" },
          ],
        },
      ],
    };

    const readingRender = render(
      createElement(ExamQuestionGroupRenderer, {
        group,
        answers: {},
        flaggedIds: new Set<string>(),
        onAnswerChange: vi.fn(),
      }),
    );

    await waitFor(() => {
      const img = readingRender.container.querySelector("figure img");
      expect(img).not.toBeNull();
      expect(img?.getAttribute("src")).toBe("/api/v1/media/images/stream/library-map.png");
    });
    readingRender.unmount();

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const listeningRender = render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(ListeningExamView, {
          parts: [
            {
              id: "part-1",
              partNumber: 1,
              partType: "SECTION",
              title: "Recording 1",
              questionCount: 1,
              questionNumberRange: { start: 1, end: 1 },
              questionGroups: [group],
            },
          ],
          activePartId: "part-1",
          onSelectPart: vi.fn(),
          answers: {},
          flaggedIds: new Set<string>(),
          activeQuestionId: null,
          onAnswerChange: vi.fn(),
        }),
      ),
    );

    await waitFor(() => {
      const img = listeningRender.container.querySelector("figure img");
      expect(img).not.toBeNull();
      expect(img?.getAttribute("src")).toBe("/api/v1/media/images/stream/library-map.png");
    });
    listeningRender.unmount();
    vi.unstubAllEnvs();
  });
});

