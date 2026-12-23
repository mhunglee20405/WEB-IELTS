import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import HomePage from "./page";
import WelcomePage from "./welcome/page";
import PrivacyPage from "./privacy/page";
import TermsPage from "./terms/page";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
vi.mock("@/components/auth/auth-provider", () => ({
  useAuth: () => ({ status: "unauthenticated", user: null, recovery: null }),
}));

beforeEach(() => {
  replace.mockReset();
});

it("redirects unauthenticated visitors on / straight to /login", () => {
  render(<HomePage />);
  expect(replace).toHaveBeenCalledWith("/login");
});

it("keeps /welcome accessible without login and offers a local vocabulary preview", () => {
  render(<WelcomePage />);
  expect(replace).not.toHaveBeenCalled();
  const main = within(screen.getByRole("main"));
  expect(main.getByRole("link", { name: "Đăng nhập" })).toHaveAttribute("href", "/login");
  expect(main.getByRole("link", { name: /quyền riêng tư/ })).toHaveAttribute("href", "/privacy");
  expect(main.getByRole("link", { name: /Điều khoản/ })).toHaveAttribute("href", "/terms");
  fireEvent.click(main.getByRole("button", { name: "Xem nghĩa" }));
  expect(main.getByText("cửa sông")).toBeInTheDocument();
  fireEvent.click(main.getByRole("button", { name: "Từ tiếp theo" }));
  expect(main.getByRole("heading", { name: "thrive" })).toBeInTheDocument();
  expect(main.queryByText("cửa sông")).not.toBeInTheDocument();
});

it.each([PrivacyPage, TermsPage])("provides working document navigation for %s", (Page) => {
  render(<Page />);
  const links = within(screen.getByRole("navigation", { name: "Mục lục" })).getAllByRole("link");
  for (const link of links) expect(document.getElementById(link.getAttribute("href")!.slice(1))).toBeTruthy();
  expect(screen.getByRole("main")).toHaveTextContent("Google Sheets");
});
