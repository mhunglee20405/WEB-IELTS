import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { config, proxy } from "./proxy";

function createProxyRequest(
  pathWithQuery: string,
  cookies: Record<string, string> = {},
): NextRequest {
  const req = new NextRequest(new URL(pathWithQuery, "http://localhost:3000"));
  for (const [name, value] of Object.entries(cookies)) {
    req.cookies.set(name, value);
  }
  return req;
}

describe("Next.js 16 server-side route protection proxy", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_API_MODE", "live");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("exports route matcher covering root, student, teacher, admin, change-password, and login", () => {
    expect(config.matcher).toEqual([
      "/",
      "/student/:path*",
      "/teacher/:path*",
      "/admin/:path*",
      "/change-password",
      "/login",
    ]);
  });

  it("redirects unauthenticated root / requests straight to /login while letting authenticated / pass through", () => {
    const anonRoot = proxy(createProxyRequest("/"));
    expect(anonRoot.status).toBe(307);
    expect(anonRoot.headers.get("location")).toBe("http://localhost:3000/login");

    const authedRoot = proxy(
      createProxyRequest("/", {
        refresh_token: "rt-1",
        web_ielts_role: "student",
      }),
    );
    expect(authedRoot.status).toBe(200);
    expect(authedRoot.headers.get("x-middleware-next")).toBe("1");
  });

  it("passes all routes through untouched when NEXT_PUBLIC_API_MODE is mock", () => {
    vi.stubEnv("NEXT_PUBLIC_API_MODE", "mock");

    const studentRes = proxy(createProxyRequest("/student/dashboard"));
    expect(studentRes.status).toBe(200);
    expect(studentRes.headers.get("x-middleware-next")).toBe("1");

    const adminRes = proxy(createProxyRequest("/admin/users"));
    expect(adminRes.status).toBe(200);
    expect(adminRes.headers.get("x-middleware-next")).toBe("1");
  });

  it("redirects unauthenticated requests on protected routes to /login?next=...", () => {
    const teacherRes = proxy(
      createProxyRequest("/teacher/exercises?skill=READING&page=2"),
    );
    expect(teacherRes.status).toBe(307);
    expect(teacherRes.headers.get("location")).toBe(
      "http://localhost:3000/login?next=%2Fteacher%2Fexercises%3Fskill%3DREADING%26page%3D2",
    );

    const studentRes = proxy(createProxyRequest("/student/dashboard"));
    expect(studentRes.status).toBe(307);
    expect(studentRes.headers.get("location")).toBe(
      "http://localhost:3000/login?next=%2Fstudent%2Fdashboard",
    );

    const adminRes = proxy(createProxyRequest("/admin/users"));
    expect(adminRes.status).toBe(307);
    expect(adminRes.headers.get("location")).toBe(
      "http://localhost:3000/login?next=%2Fadmin%2Fusers",
    );

    const changePwRes = proxy(createProxyRequest("/change-password"));
    expect(changePwRes.status).toBe(307);
    expect(changePwRes.headers.get("location")).toBe(
      "http://localhost:3000/login?next=%2Fchange-password",
    );
  });

  it("redirects cross-role requests to /unauthorized when web_ielts_role mismatches portal", () => {
    const studentOnAdmin = proxy(
      createProxyRequest("/admin/users", {
        refresh_token: "rt-1",
        web_ielts_role: "student",
      }),
    );
    expect(studentOnAdmin.status).toBe(307);
    expect(studentOnAdmin.headers.get("location")).toBe(
      "http://localhost:3000/unauthorized",
    );

    const studentOnTeacher = proxy(
      createProxyRequest("/teacher/dashboard", {
        refresh_token: "rt-1",
        web_ielts_role: "student",
      }),
    );
    expect(studentOnTeacher.status).toBe(307);
    expect(studentOnTeacher.headers.get("location")).toBe(
      "http://localhost:3000/unauthorized",
    );

    const teacherOnAdmin = proxy(
      createProxyRequest("/admin/settings", {
        refresh_token: "rt-2",
        web_ielts_role: "teacher",
      }),
    );
    expect(teacherOnAdmin.status).toBe(307);
    expect(teacherOnAdmin.headers.get("location")).toBe(
      "http://localhost:3000/unauthorized",
    );

    const teacherOnStudent = proxy(
      createProxyRequest("/student/courses", {
        refresh_token: "rt-2",
        web_ielts_role: "teacher",
      }),
    );
    expect(teacherOnStudent.status).toBe(307);
    expect(teacherOnStudent.headers.get("location")).toBe(
      "http://localhost:3000/unauthorized",
    );
  });

  it("allows multi-role 'teacher,admin' cookie into both /teacher/* and /admin/* while blocking /student/*", () => {
    const encodedMultiRole = encodeURIComponent("teacher,admin");

    const teacherRes = proxy(
      createProxyRequest("/teacher/translations", {
        refresh_token: "rt-multi",
        web_ielts_role: encodedMultiRole,
      }),
    );
    expect(teacherRes.status).toBe(200);
    expect(teacherRes.headers.get("x-middleware-next")).toBe("1");

    const adminRes = proxy(
      createProxyRequest("/admin/audit", {
        refresh_token: "rt-multi",
        web_ielts_role: encodedMultiRole,
      }),
    );
    expect(adminRes.status).toBe(200);
    expect(adminRes.headers.get("x-middleware-next")).toBe("1");

    const studentRes = proxy(
      createProxyRequest("/student/dashboard", {
        refresh_token: "rt-multi",
        web_ielts_role: encodedMultiRole,
      }),
    );
    expect(studentRes.status).toBe(307);
    expect(studentRes.headers.get("location")).toBe(
      "http://localhost:3000/unauthorized",
    );
  });

  it("allows protected route passthrough when HttpOnly refresh_token exists even if role hint cookie is missing", () => {
    const res = proxy(
      createProxyRequest("/student/dashboard", {
        refresh_token: "rt-only",
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });

  it("leaves login accessible until LoginForm verifies the session and sanitizes next", () => {
    const cases: Record<string, string>[] = [
      { web_ielts_role: "student" },
      { web_ielts_role: "teacher", refresh_token: "rt-tch" },
    ];
    for (const cookies of cases) {
      const response = proxy(createProxyRequest("/login?next=%2Fteacher%2Fcourses", cookies));
      expect(response.headers.get("x-middleware-next")).toBe("1");
    }

    // Unauthenticated /login passes through
    const unauthLoginRes = proxy(createProxyRequest("/login"));
    expect(unauthLoginRes.status).toBe(200);
    expect(unauthLoginRes.headers.get("x-middleware-next")).toBe("1");
  });
});
