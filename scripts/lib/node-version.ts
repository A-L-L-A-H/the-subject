/**
 * The concrete Node version a range admits at its lowest point.
 *
 * `package.json` declares a range (`^22.16 || ^23.11 || >=24.10`) because a
 * runtime accepts many versions, but a SEA build downloads one exact Node
 * release and names its URL with it. This resolves the range to that release.
 */
export function resolveMinNodeVersion(enginesNode: string): string {
  let minimum: string | undefined;
  for (const alternative of enginesNode.split("||")) {
    const candidate = parseAlternative(alternative.trim());
    if (candidate === undefined) continue;
    if (minimum === undefined || compareNodeVersions(candidate, minimum) < 0) {
      minimum = candidate;
    }
  }
  if (minimum === undefined) {
    throw new Error(`Could not resolve a concrete version from engines.node "${enginesNode}".`);
  }
  return minimum;
}

/**
 * The exact Node.js version required for SEA (Single Executable Applications) builds.
 * tsdown enforces a minimum SEA version of 25.7.0.
 * This is separate from the runtime engine minimum.
 */
export const SEA_NODE_VERSION = "25.7.0";

function parseAlternative(alternative: string): string | undefined {
  const version = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(
    alternative.replace(/^[\^~\u003e\u003c=]+/, "").trim(),
  );
  if (version === null) return undefined;
  return `${version[1]}.${version[2] ?? "0"}.${version[3] ?? "0"}`;
}

function compareNodeVersions(left: string, right: string): number {
  const leftParts = left.split(".").map(Number);
  const rightParts = right.split(".").map(Number);
  for (let index = 0; index < 3; index += 1) {
    const difference = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}
