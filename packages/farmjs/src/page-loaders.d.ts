/** The app's Markdown pages, one loader each, from the docs Vite plugin (see `vite.ts`). */
declare module "virtual:farming-labs-farmjs/page-loaders" {
  const pageLoaders: Record<string, import("./page-modules.js").FarmDocsMdxLoader>;
  export default pageLoaders;
}
