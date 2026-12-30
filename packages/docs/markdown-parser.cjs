// Node can require the ESM parser on first use. Other hosts import it directly.
let parser;
exports.loadMarkdownParser = () =>
  (parser ??= require("./dist/markdown-parser.mjs").loadMarkdownParser());
