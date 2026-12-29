import { randomBytes } from "node:crypto";
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, parse } from "node:path";

function createErrnoError(code: string, message: string): NodeJS.ErrnoException {
  const error = new Error(message) as NodeJS.ErrnoException;
  error.code = code;
  return error;
}

function resolveLinkTarget(
  realParentDir: string,
  linkTarget: string,
  enoentError: unknown,
): string {
  const root = isAbsolute(linkTarget) ? parse(linkTarget).root : "";
  let current = root || realParentDir;
  const relativePart = root ? linkTarget.slice(root.length) : linkTarget;
  const segments = relativePart.split(process.platform === "win32" ? /[/\\]/ : "/");
  const lastSegment = segments.at(-1);
  if (!lastSegment || lastSegment === "." || lastSegment === "..") {
    throw enoentError;
  }

  let missingError: unknown;
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i]!;
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (missingError !== undefined) throw missingError;
      current = dirname(current);
      continue;
    }
    current = join(current, segment);
    if (i < segments.length - 1 && missingError === undefined) {
      try {
        current = realpathSync.native(current);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        let isExistingEntry = false;
        try {
          lstatSync(current);
          isExistingEntry = true;
        } catch (lstatError) {
          if ((lstatError as NodeJS.ErrnoException).code !== "ENOENT") throw lstatError;
        }
        // An existing dangling symlink cannot be turned into a directory via mkdirSync.
        if (isExistingEntry) throw error;
        missingError = error;
        continue;
      }
      if (!statSync(current).isDirectory()) {
        throw createErrnoError("ENOTDIR", `ENOTDIR: not a directory, resolve '${current}'`);
      }
    }
  }
  return current;
}

function resolveDanglingSymlink(filePath: string, enoentError: unknown): string {
  let current = filePath;
  const seen = new Set<string>();
  while (true) {
    let linkTarget: string;
    try {
      linkTarget = readlinkSync(current);
    } catch (readlinkError) {
      if ((readlinkError as NodeJS.ErrnoException).code === "ENOENT") {
        return current;
      }
      throw readlinkError;
    }
    const realParentDir = realpathSync.native(dirname(current));
    const canonicalCurrent = join(realParentDir, basename(current));
    if (seen.has(canonicalCurrent)) throw enoentError;
    seen.add(canonicalCurrent);
    current = resolveLinkTarget(realParentDir, linkTarget, enoentError);
  }
}

function resolveAtomicTarget(filePath: string): { targetPath: string; mode?: number } {
  let lstat;
  try {
    lstat = lstatSync(filePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { targetPath: filePath };
    }
    throw error;
  }

  if (!lstat.isSymbolicLink()) {
    return { targetPath: filePath, mode: lstat.mode & 0o777 };
  }

  try {
    // Use native realpath(3): Node's JS `realpathSync` collapses `symlink/..` lexically.
    const targetPath = realpathSync.native(filePath);
    return { targetPath, mode: statSync(targetPath).mode & 0o777 };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw error;
    }
    // Dangling symlink: follow the link chain against physical parent dirs so
    // rename populates the real target instead of replacing the symlink.
    return { targetPath: resolveDanglingSymlink(filePath, error) };
  }
}

export function writeFileAtomically(filePath: string, content: string): void {
  const { targetPath, mode } = resolveAtomicTarget(filePath);
  mkdirSync(dirname(targetPath), { recursive: true });
  const tempPath = join(
    dirname(targetPath),
    `.${basename(targetPath)}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`,
  );
  try {
    writeFileSync(tempPath, content, mode !== undefined ? { encoding: "utf8", mode } : "utf8");
    if (mode !== undefined) {
      chmodSync(tempPath, mode);
    }
    renameSync(tempPath, targetPath);
  } catch (error) {
    try {
      rmSync(tempPath, { force: true });
    } catch {
      // Preserve the original write, chmod, or rename failure.
    }
    throw error;
  }
}
