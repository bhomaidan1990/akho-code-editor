export function isSingleFileName(name: string): boolean {
  return Boolean(
    name &&
    name !== "." &&
    name !== ".." &&
    !name.includes("/") &&
    !name.includes("\\") &&
    !name.includes("\0"),
  );
}

export function explorerParentDirectory(path: string): string {
  const separator = path.lastIndexOf("/");
  return separator < 0 ? "." : path.slice(0, separator);
}

export function explorerDirectoryForEntry(
  path: string,
  isDirectory: boolean,
): string {
  return isDirectory ? path : explorerParentDirectory(path);
}

export function explorerChildPath(directory: string, name: string): string {
  return directory === "." || directory === "" ? name : `${directory}/${name}`;
}

export function explorerAncestorDirectories(directory: string): string[] {
  if (!directory || directory === ".") return [];
  const ancestors: string[] = [];
  let current = "";
  for (const segment of directory.split("/").filter(Boolean)) {
    current = current ? `${current}/${segment}` : segment;
    ancestors.push(current);
  }
  return ancestors;
}

export function workspaceRelativePath(
  path: string,
  workspacePath: string,
): string {
  const plain = path.replaceAll("\\", "/");
  const rawRoot = workspacePath.replaceAll("\\", "/");
  const root = rawRoot === "/" ? "/" : rawRoot.replace(/\/+$/, "");
  if (!root) return plain;
  if (plain === root) return ".";
  const prefix = root === "/" ? "/" : `${root}/`;
  return plain.startsWith(prefix) ? plain.slice(prefix.length) : plain;
}
