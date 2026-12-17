const FILE_MENTION = /@(?:"([^"]+)"|([A-Za-z0-9_./-]+))/g;

function safeRelativePath(path: string): boolean {
  const normalized = path.replaceAll("\\", "/");
  return (
    normalized.length > 0 &&
    !normalized.startsWith("/") &&
    !normalized.split("/").includes("..")
  );
}

export function extractFileMentions(
  prompt: string,
  maximum = 4,
): readonly string[] {
  const paths: string[] = [];
  const seen = new Set<string>();
  for (const match of prompt.matchAll(FILE_MENTION)) {
    const path = (match[1] ?? match[2] ?? "").replaceAll("\\", "/");
    if (!safeRelativePath(path) || seen.has(path)) continue;
    seen.add(path);
    paths.push(path);
    if (paths.length >= maximum) break;
  }
  return Object.freeze(paths);
}
