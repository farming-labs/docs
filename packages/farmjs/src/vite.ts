// `@farming-labs/farmjs/vite`. The plugin lives in vite-plugin.ts and loads the MDX toolchain
// on demand; the compile-option helpers below need it, so importing this entry loads it.
export {
  docsMdx,
  resolveFarmDocsCodeBlockThemes,
  resolveFarmDocsViteContentRoots,
  type FarmDocsCodeBlockThemes,
  type FarmDocsMdxOptions,
} from "./vite-plugin.js";
export {
  createCanonicalDocsRemarkHeading,
  createFarmDocsMdxCompileOptions,
  FARM_DOCS_PRELOADED_CODE_LANGUAGES,
  loadFarmDocsMdxCompileOptions,
  remarkAgentOnlyBody,
  remarkStandaloneCodeLabels,
} from "./mdx-compiler.js";
