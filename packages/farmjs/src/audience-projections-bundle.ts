/**
 * Build-time human and agent projections of the docs pages, as JSON text keyed by a SHA-256 of
 * each page body (see audience-projections.ts).
 *
 * `docsAudienceProjectionsBundle()` replaces this module in production builds. The undefined
 * fallback keeps development, tests, and direct Node use on the runtime projection.
 */
export const bundledAudienceProjections: string | undefined = undefined;
