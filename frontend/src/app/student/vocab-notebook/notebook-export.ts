import type { UserVocabNotebookEntry } from "@/lib/api/types";

function cell(value?: string) {
  const text = value ?? "";
  // Quoting alone doesn't prevent formulas in spreadsheet importers.
  const safe = /^\s*[=+@-]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function notebookCsv(entries: UserVocabNotebookEntry[]) {
  const rows = [
    ["Từ vựng", "Từ loại", "IPA", "Nghĩa", "Ngữ cảnh", "Ghi chú", "Diễn đạt khác", "Bài đọc", "Ngày lưu", "Trạng thái"],
    ...entries.map(e => [e.word, e.partOfSpeech, e.ipa, e.meaningVi, e.contextSentence, e.personalNote,
      e.paraphraseNote, e.sourcePassageTitle || e.sourceTestTitle, e.createdAt, e.status === "mastered" ? "Đã thuộc" : "Đang học"]),
  ];
  return "\uFEFF" + rows.map(row => row.map(cell).join(",")).join("\r\n");
}
