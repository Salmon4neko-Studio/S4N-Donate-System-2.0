export const DEFAULT_DOCUMENT_TITLE = "S4N 捐款系統";

/** Browser tab title. An empty site name keeps the built-in document title. */
export function donateDocumentTitle(siteName: string | null | undefined): string {
  if (siteName === null || siteName === undefined) return DEFAULT_DOCUMENT_TITLE;
  const text = siteName.trim();
  return text === "" ? DEFAULT_DOCUMENT_TITLE : text;
}
