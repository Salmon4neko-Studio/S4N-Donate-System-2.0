import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_DOCUMENT_TITLE, donateDocumentTitle } from "./donate-document.ts";

test("donate document title uses the site name and falls back to the built-in title", () => {
  assert.equal(donateDocumentTitle(null), DEFAULT_DOCUMENT_TITLE);
  assert.equal(donateDocumentTitle(undefined), DEFAULT_DOCUMENT_TITLE);
  assert.equal(donateDocumentTitle("   "), DEFAULT_DOCUMENT_TITLE);
  assert.equal(donateDocumentTitle("夜雨的頻道"), "夜雨的頻道");
  assert.equal(donateDocumentTitle("  夜雨的頻道  "), "夜雨的頻道");
  assert.equal(DEFAULT_DOCUMENT_TITLE, "S4N 捐款系統");
});
