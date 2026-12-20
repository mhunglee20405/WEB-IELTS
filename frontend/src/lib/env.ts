import { z } from "@/lib/zod";

const envSchema = z.object({
  NEXT_PUBLIC_API_BASE_URL: z
    .string()
    .trim()
    .min(1)
    .default("http://localhost:3001/api/v1"),

  NEXT_PUBLIC_API_MODE: z.enum(["live", "mock"]).default("live"),

  NEXT_PUBLIC_DEFAULT_TIMEZONE: z
    .string()
    .trim()
    .min(1)
    .default("Asia/Ho_Chi_Minh"),

  NEXT_PUBLIC_MEDIA_UPLOAD_ORIGIN: z.string().optional().default(""),
});

const parsed = envSchema.safeParse({
  NEXT_PUBLIC_API_BASE_URL:
    process.env.NEXT_PUBLIC_API_BASE_URL || undefined,

  NEXT_PUBLIC_API_MODE:
    process.env.NEXT_PUBLIC_API_MODE || undefined,

  NEXT_PUBLIC_DEFAULT_TIMEZONE:
    process.env.NEXT_PUBLIC_DEFAULT_TIMEZONE || undefined,

  NEXT_PUBLIC_MEDIA_UPLOAD_ORIGIN:
    process.env.NEXT_PUBLIC_MEDIA_UPLOAD_ORIGIN?.trim() || undefined,
});

export const env = parsed.success
  ? parsed.data
  : {
    NEXT_PUBLIC_API_BASE_URL: "http://localhost:3001/api/v1",
    NEXT_PUBLIC_API_MODE: "live" as const,
    NEXT_PUBLIC_DEFAULT_TIMEZONE: "Asia/Ho_Chi_Minh",
    NEXT_PUBLIC_MEDIA_UPLOAD_ORIGIN: "",
  };

export function isMockApiMode(): boolean {
  const raw = process.env.NEXT_PUBLIC_API_MODE?.trim();
  if (!raw) {
    return process.env.NODE_ENV === "test";
  }
  return raw === "mock";
}