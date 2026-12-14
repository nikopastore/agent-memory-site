import fs from 'node:fs';
import path from 'node:path';

const MARKER = '.agent-memory-output';

function homeDirs(): string[] {
  const candidates = [
    process.env.HOME,
    process.env.USERPROFILE,
    process.env.HOMEDRIVE && process.env.HOMEPATH ? process.env.HOMEDRIVE + process.env.HOMEPATH : undefined,
  ];
  // The output is a physical path. Keep the configured spelling as well as
  // its real location when a parent is an alias (e.g. /var on macOS).
  return candidates
    .filter((x): x is string => typeof x === 'string' && x.length > 0)
    .flatMap((h) => [path.resolve(h), physicalPath(h)]);
}

function isInside(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

// Resolve existing ancestors as well, so a symlinked parent cannot make an
// apparently separate path refer into the source tree.
function physicalPath(location: string): string {
  const absolute = path.resolve(location);
  try {
    return fs.realpathSync(absolute);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    const parent = path.dirname(absolute);
    if (parent === absolute) throw error;
    return path.join(physicalPath(parent), path.basename(absolute));
  }
}

export function assertDisjointDirectories(source: string, out: string): void {
  const a = physicalPath(source);
  const b = physicalPath(out);
  if (isInside(a, b) || isInside(b, a)) {
    throw new Error('Source and output directories must not overlap. Choose a separate output directory.');
  }
}

/**
 * Refuse to use an output directory that would destroy user data.
 *
 * Specifically refuse paths that:
 *   - equal or contain the filesystem root, cwd, $HOME, %USERPROFILE%, or %HOMEDRIVE%%HOMEPATH%
 *   - are equal to or contain the currently-running tool's dist/ (detected via cli/index.js presence)
 *   - exist and are non-empty but lack the `.agent-memory-output` marker
 *     (i.e. we only blow away directories we ourselves created)
 */
export function assertSafeOutputDir(out: string, opts: { force?: boolean } = {}): string {
  const resolved = physicalPath(out);
  if (fs.lstatSync(path.resolve(out), { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw new Error('Refusing to use a symlink as the output directory.');
  }
  const cwd = path.resolve(process.cwd());
  const root = path.parse(resolved).root;
  const homes = homeDirs();

  // 1. Equality check against any sensitive directory.
  const sensitive = [root, cwd, ...homes];
  for (const p of sensitive) {
    if (resolved === p) {
      throw new Error(`Refusing to use output directory equal to ${p}: ${resolved}`);
    }
  }
  // 2. Containment check: refuse if the output dir CONTAINS a sensitive dir.
  for (const p of sensitive) {
    if (isInside(p, resolved) && resolved !== p) {
      throw new Error(`Refusing to use output directory that contains ${p}: ${resolved}`);
    }
  }
  // 3. Refuse to use cwd itself (already caught above) or any ancestor of cwd.
  if (isInside(cwd, resolved) && resolved !== cwd) {
    throw new Error(`Refusing to delete an ancestor of the current project: ${resolved}`);
  }

  // 4. Refuse to wipe the currently-installed package dist/ (the tool eating itself).
  const indexJs = path.join(resolved, 'cli', 'index.js');
  if (fs.existsSync(indexJs)) {
    throw new Error(
      `Refusing to use output directory that looks like an installed package dist (${resolved}). ` +
        `Pass --out <fresh-dir> e.g. --out ./site.`,
    );
  }

  // 5. Marker-file gate: if the dir exists and is non-empty, require our marker.
  if (fs.existsSync(resolved)) {
    let entries: string[] = [];
    try {
      entries = fs.readdirSync(resolved);
    } catch (err) {
      throw new Error(`Failed to read output directory ${resolved}: ${(err as Error).message}`);
    }
    if (entries.length > 0 && !opts.force) {
      const marker = path.join(resolved, MARKER);
      let hasMarker = false;
      try {
        hasMarker = fs.lstatSync(marker).isFile() &&
          JSON.parse(fs.readFileSync(marker, 'utf8'))?.generator === 'agent-memory-site';
      } catch {
        // Missing or unreadable marker: never infer permission to replace user data.
      }
      if (!hasMarker) {
        throw new Error(
          `Refusing to overwrite non-empty directory without .agent-memory-output marker: ${resolved}. ` +
            `Pass --force to override (this will delete the contents).`,
        );
      }
    }
  }

  return resolved;
}

export function writeMarker(out: string, info: Record<string, unknown> = {}): void {
  const payload = JSON.stringify({ generator: 'agent-memory-site', created_at: new Date().toISOString(), ...info }, null, 2);
  fs.writeFileSync(path.join(out, MARKER), payload);
}

export const OUTPUT_MARKER = MARKER;
