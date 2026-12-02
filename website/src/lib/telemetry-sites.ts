import { isLocalDocsTelemetryOrigin, normalizeDocsTelemetryOrigin } from "@farming-labs/docs";

/** Hosting suffixes that serve tunnels, cloud IDEs, or private networks, never a real docs site. */
const DEV_HOST_SUFFIXES = [
  "ngrok.io",
  "ngrok.app",
  "ngrok.dev",
  "ngrok-free.app",
  "ngrok-free.dev",
  "trycloudflare.com",
  "loca.lt",
  "localtunnel.me",
  "serveo.net",
  "lhr.life",
  "localhost.run",
  "ts.net",
  "devtunnels.ms",
  "app.github.dev",
  "gitpod.io",
  "csb.app",
  "webcontainer.io",
  "stackblitz.io",
  "home.arpa",
];

/** Top-level domains that are reserved or only resolve inside a private network. */
const NON_PUBLIC_TLDS = new Set([
  "test",
  "example",
  "invalid",
  "local",
  "internal",
  "lan",
  "home",
  "corp",
  "intranet",
]);

/** Hyphen-separated words in a subdomain that mark a non-production environment. */
const PREVIEW_LABEL_WORDS = new Set(["preview", "staging"]);

/** `<project>-git-<branch>-<scope>` and `<project>-<9-char id>-<scope>` deployment URLs. */
const VERCEL_DEPLOYMENT_LABEL = /^.+-(?:git-.+|[a-z0-9]{9})-.+$/;

/** Pull request environments such as `docs-pr-273` (Railway) or `site-pr-12` (Render). */
const PULL_REQUEST_LABEL = /(?:^|-)pr-\d+(?:-|$)/;

/** Deployment environments that are never production traffic. */
const PREVIEW_DEPLOYMENT_ENVIRONMENTS = new Set([
  "preview",
  "deploy-preview",
  "branch-deploy",
  "staging",
  "development",
]);

function hasHostSuffix(hostname: string, suffix: string): boolean {
  return hostname === suffix || hostname.endsWith(`.${suffix}`);
}

function isIpAddress(hostname: string): boolean {
  return hostname.includes(":") || /^\d+\.\d+\.\d+\.\d+$/.test(hostname);
}

function isPreviewDeploymentHost(labels: string[]): boolean {
  const hostname = labels.join(".");
  const [firstLabel = ""] = labels;

  if (hasHostSuffix(hostname, "vercel.app") && VERCEL_DEPLOYMENT_LABEL.test(firstLabel)) {
    return true;
  }
  // Deploy previews, branch deploys, and permalinks all use `<prefix>--<site>.netlify.app`.
  if (hasHostSuffix(hostname, "netlify.app") && firstLabel.includes("--")) return true;
  // `<project>.pages.dev` is production; anything below it is a branch or commit preview.
  if (hostname.endsWith(".pages.dev") && labels.length > 3) return true;

  // Ignore the registrable domain so a word in a brand name, such as `preview.app`, does not match.
  return labels
    .slice(0, -2)
    .some(
      (label) =>
        PULL_REQUEST_LABEL.test(label) ||
        label.split("-").some((word) => PREVIEW_LABEL_WORDS.has(word)),
    );
}

/**
 * Return whether a telemetry site origin should stay off the usage dashboard: unparseable or local
 * origins, preview, staging, and pull request deployments, dev tunnels, container hostnames, IP
 * addresses, reserved TLDs, and non-default ports.
 */
export function isHiddenTelemetrySite(candidate: string): boolean {
  const origin = normalizeDocsTelemetryOrigin(candidate);
  if (!origin || isLocalDocsTelemetryOrigin(origin)) return true;

  const url = new URL(origin);
  if (url.port) return true;

  const hostname = url.hostname.toLowerCase().replace(/\.+$/, "");
  if (isIpAddress(hostname)) return true;

  const labels = hostname.split(".");
  if (labels.length < 2) return true;
  if (NON_PUBLIC_TLDS.has(labels[labels.length - 1]!)) return true;
  if (DEV_HOST_SUFFIXES.some((suffix) => hasHostSuffix(hostname, suffix))) return true;

  return isPreviewDeploymentHost(labels);
}

/** Return whether a reported deployment environment marks preview or development traffic. */
export function isPreviewDeploymentEnvironment(environment: string): boolean {
  const normalized = environment.trim().toLowerCase();
  return PREVIEW_DEPLOYMENT_ENVIRONMENTS.has(normalized) || PULL_REQUEST_LABEL.test(normalized);
}
