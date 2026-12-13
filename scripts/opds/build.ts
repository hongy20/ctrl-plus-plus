import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assembleBook, loadOpenSpecInputs } from './assemble.ts';
import {
  buildOpdsFeed,
  buildReleaseEpubUrl,
  CATALOG_FILENAME,
  DEFAULT_GITHUB_REPO,
  DEFAULT_OPDS_BASE_URL,
  EPUB_FILENAME,
} from './opds-feed.ts';

export interface BuildCliOptions {
  readonly outDir: string;
  readonly baseUrl: string;
  readonly repo: string;
  readonly epubUrl?: string;
  readonly githubOutputPath?: string;
}

export function parseCliArgs(argv: readonly string[], repoRoot: string): BuildCliOptions {
  let outDir = join(repoRoot, 'dist-opds');
  let baseUrl = DEFAULT_OPDS_BASE_URL;
  let repo = DEFAULT_GITHUB_REPO;
  let epubUrl: string | undefined;
  let githubOutputPath: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--out-dir' && next) {
      outDir = resolve(repoRoot, next);
      i += 1;
    } else if (arg === '--base-url' && next) {
      baseUrl = next;
      i += 1;
    } else if (arg === '--repo' && next) {
      repo = next;
      i += 1;
    } else if (arg === '--epub-url' && next) {
      epubUrl = next;
      i += 1;
    } else if (arg === '--github-output' && next) {
      githubOutputPath = resolve(repoRoot, next);
      i += 1;
    }
  }

  return { outDir, baseUrl, repo, epubUrl, githubOutputPath };
}

function getLatestCommitMetadata(repoRoot: string): {
  readonly updatedIso: string;
  readonly buildDate: string;
  readonly commitSha: string;
} {
  const tryGitLog = (args: readonly string[]): string => {
    try {
      return execFileSync('git', [...args], {
        cwd: repoRoot,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
    } catch {
      return '';
    }
  };

  const raw =
    tryGitLog(['log', '-1', '--format=%cI%n%h', '--', 'openspec']) ||
    tryGitLog(['log', '-1', '--format=%cI%n%h']);

  const [rawIso, rawSha] = raw.split(/\r?\n/);
  const parsedDate = rawIso ? new Date(rawIso) : new Date();
  const validDate = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
  const updatedIso = validDate.toISOString().replace(/\.\d{3}Z$/, 'Z');
  const buildDate = updatedIso.slice(0, 10);
  const commitSha = rawSha && rawSha.trim().length > 0 ? rawSha.trim() : 'local';

  return { updatedIso, buildDate, commitSha };
}

function validateGeneratedOutputs(epubPath: string, catalogPath: string): void {
  const epubStats = statSync(epubPath);
  if (epubStats.size === 0) {
    throw new Error(`Generated EPUB is empty: ${epubPath}`);
  }

  const epubBytes = readFileSync(epubPath);
  const hasZipSignature =
    epubBytes.length >= 4 &&
    epubBytes[0] === 0x50 &&
    epubBytes[1] === 0x4b &&
    epubBytes[2] === 0x03 &&
    epubBytes[3] === 0x04;
  if (!hasZipSignature) {
    throw new Error(`Generated EPUB is not a valid ZIP archive: ${epubPath}`);
  }

  if (!epubBytes.includes('mimetype')) {
    throw new Error(`Generated EPUB is missing mimetype entry: ${epubPath}`);
  }
  if (!epubBytes.includes('EPUB/nav.xhtml') && !epubBytes.includes('toc.ncx')) {
    throw new Error(`Generated EPUB is missing navigation TOC entry: ${epubPath}`);
  }

  const catalogXml = readFileSync(catalogPath, 'utf8');
  if (
    !catalogXml.includes('<feed') ||
    !catalogXml.includes('<entry>') ||
    !catalogXml.includes('application/epub+zip') ||
    !catalogXml.includes('https://')
  ) {
    throw new Error(`Generated OPDS catalog failed structural validation: ${catalogPath}`);
  }
}

export function buildOpdsBundle(repoRoot: string, options: BuildCliOptions): {
  readonly epubPath: string;
  readonly catalogPath: string;
  readonly releaseTag: string;
  readonly epubUrl: string;
  readonly specCount: number;
  readonly changeCount: number;
  readonly updatedIso: string;
  readonly buildDate: string;
  readonly commitSha: string;
} {
  const { updatedIso, buildDate, commitSha } = getLatestCommitMetadata(repoRoot);
  const releaseTag = `specs-${buildDate}-${commitSha}`;
  const epubUrl = options.epubUrl ?? buildReleaseEpubUrl(options.repo, releaseTag);
  const inputs = loadOpenSpecInputs(repoRoot);
  const book = assembleBook({
    ...inputs,
    buildDate,
    commitSha,
  });

  mkdirSync(options.outDir, { recursive: true });
  const epubPath = join(options.outDir, EPUB_FILENAME);
  const catalogPath = join(options.outDir, CATALOG_FILENAME);
  const cssPath = join(repoRoot, 'scripts', 'opds', 'epub.css');

  const workDir = mkdtempSync(join(tmpdir(), 'ctrl-plus-plus-opds-'));
  try {
    const markdownPath = join(workDir, 'book.md');
    writeFileSync(markdownPath, book.markdown, 'utf8');

    execFileSync(
      'pandoc',
      [
        '--from=markdown',
        '--to=epub3',
        '--toc',
        '--toc-depth=2',
        '--split-level=2',
        `--css=${cssPath}`,
        `--metadata=title:${book.title}`,
        '--metadata=author:Ctrl++',
        '--metadata=lang:en',
        `--metadata=date:${buildDate}`,
        '-o',
        epubPath,
        markdownPath,
      ],
      { cwd: repoRoot, stdio: 'inherit' },
    );
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }

  const epubByteLength = statSync(epubPath).size;
  const catalogXml = buildOpdsFeed({
    baseUrl: options.baseUrl,
    epubUrl,
    bookTitle: book.title,
    updatedIso,
    buildDate,
    commitSha,
    specCount: book.specCount,
    changeCount: book.changeCount,
    epubByteLength,
  });
  writeFileSync(catalogPath, catalogXml, 'utf8');

  validateGeneratedOutputs(epubPath, catalogPath);

  if (options.githubOutputPath) {
    const outputs = [
      `release_tag=${releaseTag}`,
      `build_date=${buildDate}`,
      `commit_sha=${commitSha}`,
      `spec_count=${book.specCount}`,
      `change_count=${book.changeCount}`,
      `epub_url=${epubUrl}`,
      '',
    ].join('\n');
    appendFileSync(options.githubOutputPath, outputs, 'utf8');
  }

  return {
    epubPath,
    catalogPath,
    releaseTag,
    epubUrl,
    specCount: book.specCount,
    changeCount: book.changeCount,
    updatedIso,
    buildDate,
    commitSha,
  };
}

const isEntrypoint =
  process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (isEntrypoint) {
  const repoRoot = process.cwd();
  const cliOptions = parseCliArgs(process.argv.slice(2), repoRoot);
  const result = buildOpdsBundle(repoRoot, cliOptions);
  console.log(
    `Built EPUB (${result.specCount} specs, ${result.changeCount} active changes @ ${result.commitSha}, release ${result.releaseTag}) -> ${result.epubPath}`,
  );
  console.log(`Built OPDS catalog (${result.updatedIso}, asset ${result.epubUrl}) -> ${result.catalogPath}`);
}
