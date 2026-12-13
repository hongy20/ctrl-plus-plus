export const DEFAULT_OPDS_BASE_URL = 'https://hongy20.github.io/ctrl-plus-plus/opds/';
export const DEFAULT_GITHUB_REPO = 'hongy20/ctrl-plus-plus';
export const EPUB_FILENAME = 'ctrl-plus-plus-specs.epub';
export const CATALOG_FILENAME = 'catalog.xml';

export interface BuildOpdsFeedOptions {
  readonly baseUrl?: string;
  readonly epubUrl?: string;
  readonly epubFilename?: string;
  readonly catalogFilename?: string;
  readonly bookTitle: string;
  readonly updatedIso: string;
  readonly buildDate: string;
  readonly commitSha: string;
  readonly specCount: number;
  readonly changeCount: number;
  readonly epubByteLength?: number;
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function assertHttpsUrl(rawUrl: string, label: string): string {
  const trimmed = rawUrl.trim();
  if (!/^https:\/\//i.test(trimmed)) {
    throw new Error(`OPDS ${label} must be an absolute https:// URL, received: ${rawUrl}`);
  }
  return trimmed;
}

function normalizeBaseUrl(baseUrl: string): string {
  const trimmed = assertHttpsUrl(baseUrl, 'baseUrl');
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
}

export function buildReleaseEpubUrl(
  repo: string,
  releaseTag: string,
  epubFilename: string = EPUB_FILENAME,
): string {
  const cleanRepo = repo.trim().replace(/^\/+|\/+$/g, '');
  const cleanTag = releaseTag.trim();
  if (!cleanRepo || !cleanRepo.includes('/')) {
    throw new Error(`Invalid GitHub repository slug: ${repo}`);
  }
  if (!cleanTag) {
    throw new Error('Release tag must be non-empty');
  }
  return `https://github.com/${cleanRepo}/releases/download/${encodeURIComponent(cleanTag)}/${encodeURIComponent(epubFilename)}`;
}

export function buildOpdsFeed(options: BuildOpdsFeedOptions): string {
  const baseUrl = normalizeBaseUrl(options.baseUrl ?? DEFAULT_OPDS_BASE_URL);
  const epubFilename = options.epubFilename ?? EPUB_FILENAME;
  const catalogFilename = options.catalogFilename ?? CATALOG_FILENAME;

  const catalogUrl = `${baseUrl}${catalogFilename}`;
  const epubUrl = options.epubUrl
    ? assertHttpsUrl(options.epubUrl, 'epubUrl')
    : `${baseUrl}${epubFilename}`;

  const specLabel = options.specCount === 1 ? '1 specification' : `${options.specCount} specifications`;
  const changeLabel =
    options.changeCount === 1 ? '1 active change' : `${options.changeCount} active changes`;
  const summary = `Updated ${options.buildDate} (commit ${options.commitSha}) — Part I: ${specLabel}; Active changes: ${changeLabel}.`;

  const lengthAttr =
    options.epubByteLength !== undefined && Number.isFinite(options.epubByteLength) && options.epubByteLength > 0
      ? ` length="${Math.floor(options.epubByteLength)}"`
      : '';

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/terms/">',
    '  <id>urn:ctrl-plus-plus:openspec:catalog</id>',
    '  <title>Ctrl++ OpenSpec Documentation</title>',
    `  <updated>${escapeXml(options.updatedIso)}</updated>`,
    '  <author>',
    '    <name>Ctrl++</name>',
    '  </author>',
    `  <link rel="self" href="${escapeXml(catalogUrl)}" type="application/atom+xml;profile=opds-catalog;kind=acquisition"/>`,
    `  <link rel="start" href="${escapeXml(catalogUrl)}" type="application/atom+xml;profile=opds-catalog;kind=acquisition"/>`,
    '  <entry>',
    '    <id>urn:ctrl-plus-plus:openspec:ebook</id>',
    `    <title>${escapeXml(options.bookTitle)}</title>`,
    `    <updated>${escapeXml(options.updatedIso)}</updated>`,
    '    <author>',
    '      <name>Ctrl++</name>',
    '    </author>',
    '    <dc:language>en</dc:language>',
    `    <dc:issued>${escapeXml(options.buildDate)}</dc:issued>`,
    `    <summary type="text">${escapeXml(summary)}</summary>`,
    `    <link rel="http://opds-spec.org/acquisition" href="${escapeXml(epubUrl)}" type="application/epub+zip"${lengthAttr}/>`,
    '  </entry>',
    '</feed>',
    '',
  ].join('\n');
}
