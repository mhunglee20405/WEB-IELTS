export type SanitizePreset = "richText" | "inline";

const SANITIZE_CONFIGS: Record<
  SanitizePreset,
  { elements: string[]; attributes: string[] }
> = {
  richText: {
    elements: [
      "p",
      "br",
      "b",
      "strong",
      "i",
      "em",
      "u",
      "s",
      "del",
      "sub",
      "sup",
      "a",
      "hr",
      "pre",
      "ul",
      "ol",
      "li",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "blockquote",
      "table",
      "colgroup",
      "col",
      "thead",
      "tbody",
      "tr",
      "th",
      "td",
      "span",
      "div",
      "img",
      "figure",
      "figcaption",
    ],
    attributes: [
      "class",
      "style",
      "src",
      "alt",
      "width",
      "height",
      "title",
      "colspan",
      "rowspan",
      "href",
      "target",
      "rel",
    ],
  },
  inline: {
    elements: ["b", "strong", "i", "em", "u", "s", "del", "sub", "sup", "br", "span"],
    attributes: ["class"],
  },
};

const FORBIDDEN_TAGS = [
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "svg",
  "math",
  "form",
  "input",
  "button",
  "textarea",
  "select",
];

const FORBIDDEN_CONTENT_TAGS = [
  ...FORBIDDEN_TAGS,
  "noscript",
  "noembed",
  "noframes",
  "plaintext",
  "xmp",
];

type DOMPurifyInstance = typeof import("dompurify").default;

let domPurifyPromise: Promise<DOMPurifyInstance> | null = null;

async function loadDOMPurify(): Promise<DOMPurifyInstance> {
  domPurifyPromise ??= import("dompurify").then((mod) => mod.default ?? mod);
  return domPurifyPromise;
}

type ElementWithSanitizer = Element & {
  setHTML: (
    input: string,
    options?: {
      sanitizer?: {
        elements?: string[];
        attributes?: string[];
      };
    },
  ) => void;
};

const SAFE_IMAGE_SRC_RE = /^(?:https?:\/\/|\/(?![/\\]))/i;
const DANGEROUS_STYLE_DECL_RE =
  /(?:\bposition\s*:\s*(?:fixed|sticky|absolute)\b|url\s*\(|expression\s*\()/i;

function splitCssDeclarations(rawStyle: string): string[] {
  const withoutComments = rawStyle.replace(/\/\*[\s\S]*?\*\//g, "");
  const declarations: string[] = [];
  let current = "";
  let parenDepth = 0;
  let quoteChar: "'" | '"' | null = null;

  for (let i = 0; i < withoutComments.length; i += 1) {
    const ch = withoutComments[i]!;
    if (quoteChar) {
      current += ch;
      if (ch === quoteChar && withoutComments[i - 1] !== "\\") {
        quoteChar = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quoteChar = ch;
      current += ch;
      continue;
    }
    if (ch === "(") {
      parenDepth += 1;
      current += ch;
      continue;
    }
    if (ch === ")" && parenDepth > 0) {
      parenDepth -= 1;
      current += ch;
      continue;
    }
    if (ch === ";" && parenDepth === 0) {
      const trimmed = current.trim();
      if (trimmed) declarations.push(trimmed);
      current = "";
      continue;
    }
    current += ch;
  }

  const trailing = current.trim();
  if (trailing) {
    declarations.push(trailing);
  }
  return declarations;
}

function stripDisallowedImageSources(root: ParentNode): void {
  const images = root.querySelectorAll("img");
  images.forEach((img) => {
    const rawSrc = (img.getAttribute("src") ?? "").trim();
    if (!rawSrc || !SAFE_IMAGE_SRC_RE.test(rawSrc)) {
      img.remove();
    }
  });
}

function stripDangerousInlineStyles(root: ParentNode): void {
  const styledNodes = root.querySelectorAll("[style]");
  styledNodes.forEach((el) => {
    const rawStyle = el.getAttribute("style") ?? "";
    if (!rawStyle.trim()) {
      el.removeAttribute("style");
      return;
    }
    const declarations = splitCssDeclarations(rawStyle);
    const safeDeclarations = declarations.filter((decl) => !DANGEROUS_STYLE_DECL_RE.test(decl));
    if (safeDeclarations.length === 0) {
      el.removeAttribute("style");
    } else if (safeDeclarations.length !== declarations.length) {
      el.setAttribute("style", safeDeclarations.join("; "));
    }
  });
}

function isAllowedAnchorHref(rawHref: string): boolean {
  const trimmed = rawHref.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("#")) return true;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === "https:" ||
      parsed.protocol === "http:" ||
      parsed.protocol === "mailto:"
    );
  } catch {
    return false;
  }
}

function sanitizeAnchors(root: ParentNode): void {
  const anchors = root.querySelectorAll("a");
  anchors.forEach((anchor) => {
    const rawHref = anchor.getAttribute("href");
    if (rawHref !== null && !isAllowedAnchorHref(rawHref)) {
      anchor.removeAttribute("href");
    }
    const target = (anchor.getAttribute("target") ?? "").trim().toLowerCase();
    if (target === "_blank") {
      anchor.setAttribute("target", "_blank");
      anchor.setAttribute("rel", "noopener noreferrer");
    } else if (target && target !== "_self") {
      anchor.removeAttribute("target");
    }
  });
}

function postProcessDetachedTree(root: ParentNode): void {
  stripDisallowedImageSources(root);
  stripDangerousInlineStyles(root);
  sanitizeAnchors(root);
}

/**
 * Safely parses and inserts untrusted HTML into an element via an inert detached `<template>`
 * BEFORE moving sanitized nodes into the live DOM (`element.replaceChildren(template.content)`).
 */
export async function safeSetHtml(
  element: Element,
  html: string,
  preset: SanitizePreset = "richText",
  shouldAbort?: () => boolean,
): Promise<void> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return;
  }
  if (shouldAbort?.()) {
    return;
  }

  const { elements, attributes } = SANITIZE_CONFIGS[preset];

  if (typeof Element !== "undefined" && "setHTML" in Element.prototype) {
    try {
      const template = document.createElement("template");
      const detachedHost = template.content.ownerDocument.createElement("div");
      (detachedHost as unknown as ElementWithSanitizer).setHTML(html, {
        sanitizer: { elements, attributes },
      });
      postProcessDetachedTree(detachedHost);
      template.content.append(...Array.from(detachedHost.childNodes));
      if (shouldAbort?.()) {
        return;
      }
      element.replaceChildren(template.content);
      return;
    } catch {
      // Fallback to DOMPurify when browser native setHTML rejects SanitizerConfig
    }
  }

  const DOMPurify = await loadDOMPurify();
  if (shouldAbort?.()) {
    return;
  }

  const clean = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [...elements, "#text"],
    ALLOWED_ATTR: attributes,
    FORBID_TAGS: FORBIDDEN_TAGS,
    FORBID_CONTENTS: FORBIDDEN_CONTENT_TAGS,
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
    KEEP_CONTENT: true,
  });

  const template = document.createElement("template");
  template.innerHTML = clean;
  postProcessDetachedTree(template.content);
  element.replaceChildren(template.content);
}

/**
 * Produces a sanitized HTML string (for non-DOM / asynchronous preview pipelines).
 * Server-side calls escape angle brackets so untrusted HTML is never emitted raw during SSR.
 */
export async function sanitizeHtml(
  html: string,
  preset: SanitizePreset = "richText",
): Promise<string> {
  if (!html) {
    return "";
  }

  if (typeof window === "undefined" || typeof document === "undefined") {
    return escapeHtmlText(html);
  }

  const { elements, attributes } = SANITIZE_CONFIGS[preset];

  if ("setHTML" in Element.prototype) {
    try {
      const template = document.createElement("template");
      const detachedHost = template.content.ownerDocument.createElement("div");
      (detachedHost as unknown as ElementWithSanitizer).setHTML(html, {
        sanitizer: { elements, attributes },
      });
      postProcessDetachedTree(detachedHost);
      return detachedHost.innerHTML;
    } catch {
      // Fallback to DOMPurify when browser native setHTML rejects SanitizerConfig
    }
  }

  const DOMPurify = await loadDOMPurify();
  const clean = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [...elements, "#text"],
    ALLOWED_ATTR: attributes,
    FORBID_TAGS: FORBIDDEN_TAGS,
    FORBID_CONTENTS: FORBIDDEN_CONTENT_TAGS,
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
    KEEP_CONTENT: true,
  });
  const template = document.createElement("template");
  template.innerHTML = clean;
  postProcessDetachedTree(template.content);
  return template.innerHTML;
}

export function escapeHtmlText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Validates external URLs so only HTTP/HTTPS URLs are accepted.
 */
export function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Validates diagram and media image URLs, accepting relative paths (`/api/v1/media/...`, `/images/...`),
 * `https://` URLs, and local development `http://localhost` / `127.0.0.1` URLs.
 */
export function isSafeMediaOrDiagramUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return false;
  }
  if (/^\/(?![/\\])/.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:") {
      return true;
    }
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" ||
        parsed.hostname === "127.0.0.1" ||
        parsed.hostname === "[::1]")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Validates HTTPS-only external URLs (such as Google Meet links).
 */
export function isHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const SAFE_MOCK_AUDIO_DATA_URL_RE =
  /^data:audio\/(?:wav|mpeg|mp3|ogg|webm|mp4);base64,[A-Za-z0-9+/=]+$/i;

/**
 * Validates signed audio stream URLs, permitting `/...` and HTTP/HTTPS URLs in all modes,
 * plus bounded base64 `data:audio/*` payloads only when explicitly enabled in dev mock mode.
 */
export function isSafeAudioStreamUrl(rawUrl: string, allowMockDataUrl = false): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (/^\/(?![/\\])/.test(trimmed)) return true;
  if (allowMockDataUrl && SAFE_MOCK_AUDIO_DATA_URL_RE.test(trimmed)) return true;
  return isSafeExternalUrl(trimmed);
}
