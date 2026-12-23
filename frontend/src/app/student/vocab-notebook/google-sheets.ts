import type { UserVocabNotebookEntry } from "@/lib/api/types";
import { notebookRows } from "./notebook-export";

const scope = "https://www.googleapis.com/auth/drive.file";
type TokenResponse = { access_token?: string; error?: string; scope?: string };
type GoogleOAuth = {
  initTokenClient(options: {
    client_id: string;
    scope: string;
    include_granted_scopes: boolean;
    callback: (result: TokenResponse) => void;
    error_callback: (result: { type: string }) => void;
  }): { requestAccessToken(): void };
};

export class SheetsError extends Error {}

// Start synchronously inside the click handler so the browser permits the OAuth popup.
function authorize(clientId: string) {
  const oauth = (window as Window & { google?: { accounts?: { oauth2?: GoogleOAuth } } })
    .google?.accounts?.oauth2;
  if (!oauth) throw new SheetsError("Không tải được kết nối Google. Hãy tải lại trang hoặc dùng CSV.");
  return new Promise<string>((resolve, reject) => {
    const client = oauth.initTokenClient({
      client_id: clientId,
      scope,
      include_granted_scopes: false,
      callback: result => {
        if (result.error || !result.access_token || !result.scope?.split(" ").includes(scope)) {
          reject(new SheetsError("Chưa được cấp quyền tạo bảng tính. Bạn có thể thử lại hoặc tải CSV."));
          return;
        }
        resolve(result.access_token);
      },
      error_callback: ({ type }) => reject(new SheetsError(
        type === "popup_closed" ? "Đã hủy kết nối Google." :
          "Không mở được Google. Hãy cho phép cửa sổ bật lên và thử lại.",
      )),
    });
    client.requestAccessToken();
  });
}

export async function exportToSheets(clientId: string, loadNotebook: () => Promise<UserVocabNotebookEntry[]>) {
  const token = await authorize(clientId);
  const entries = await loadNotebook();
  const rows = notebookRows(entries);
  const widths = [180, 90, 160, 240, 380, 260, 220, 220, 200, 120];
  const rowData = rows.map((row, index) => ({
    values: row.map(value => ({
      // Explicit text cells keep notes and words beginning with "=" literal.
      userEnteredValue: { stringValue: value ?? "" },
      userEnteredFormat: index === 0 ? {
        backgroundColor: { red: 0.16, green: 0.13, blue: 0.38 },
        textFormat: { bold: true, foregroundColor: { red: 1, green: 1, blue: 1 } },
      } : { wrapStrategy: "WRAP", verticalAlignment: "MIDDLE" },
    })),
  }));
  const uncertain = new SheetsError("Chưa xác nhận được kết quả. Hãy kiểm tra Google Drive trước khi xuất lại để tránh tạo bản trùng.");
  // One create request includes all rows. Never retry automatically or persist the token.
  const response = await fetch("https://sheets.googleapis.com/v4/spreadsheets?fields=spreadsheetId", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      properties: { title: "RISE IELTS – Sổ từ vựng", locale: "vi_VN", timeZone: "Asia/Ho_Chi_Minh" },
      sheets: [{
        properties: {
          title: "Từ vựng",
          gridProperties: { frozenRowCount: 1, rowCount: rows.length, columnCount: widths.length },
        },
        data: [{ rowData, columnMetadata: widths.map(pixelSize => ({ pixelSize })) }],
      }],
    }),
  }).catch(() => { throw uncertain; });
  if (response.status === 401 || response.status === 403) {
    throw new SheetsError("Google từ chối tạo bảng tính. Hãy kiểm tra quyền truy cập hoặc liên hệ quản trị viên.");
  }
  if (response.status >= 500) throw uncertain;
  if (!response.ok) throw new SheetsError("Google chưa thể tạo bảng tính. Hãy thử lại sau hoặc tải CSV.");
  const result = await response.json().catch(() => null);
  if (typeof result?.spreadsheetId !== "string" || !/^[a-zA-Z0-9_-]+$/.test(result.spreadsheetId)) throw uncertain;
  return { count: entries.length, url: `https://docs.google.com/spreadsheets/d/${result.spreadsheetId}/edit` };
}
