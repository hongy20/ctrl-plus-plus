import { describe, expect, it } from 'vitest';
import { buildOpdsFeed, buildReleaseEpubUrl, escapeXml } from './opds-feed.ts';

describe('escapeXml', () => {
  it('escapes XML special characters safely', () => {
    expect(escapeXml(`A & B <tag> "quoted" 'single'`)).toBe(
      'A &amp; B &lt;tag&gt; &quot;quoted&quot; &apos;single&apos;',
    );
  });
});

describe('buildReleaseEpubUrl', () => {
  it('builds a versioned GitHub Release asset download URL', () => {
    expect(buildReleaseEpubUrl('hongy20/ctrl-plus-plus', 'specs-2026-12-13-abc1234')).toBe(
      'https://github.com/hongy20/ctrl-plus-plus/releases/download/specs-2026-12-13-abc1234/ctrl-plus-plus-specs.epub',
    );
  });
});

describe('buildOpdsFeed', () => {
  it('emits valid OPDS 1.2 Atom XML pointing catalog to Pages and EPUB acquisition to GitHub Releases', () => {
    const releaseUrl = buildReleaseEpubUrl('hongy20/ctrl-plus-plus', 'specs-2026-12-13-abc1234');
    const xml = buildOpdsFeed({
      baseUrl: 'https://hongy20.github.io/ctrl-plus-plus/opds',
      epubUrl: releaseUrl,
      bookTitle: 'Ctrl++ Specifications & Changes',
      updatedIso: '2026-12-13T12:34:56Z',
      buildDate: '2026-12-13',
      commitSha: 'abc1234',
      specCount: 11,
      changeCount: 4,
      epubByteLength: 42000,
    });

    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('xmlns="http://www.w3.org/2005/Atom"');
    expect(xml).toContain('xmlns:dc="http://purl.org/dc/terms/"');
    expect(xml).toContain('<updated>2026-12-13T12:34:56Z</updated>');
    expect(xml).toContain('<title>Ctrl++ Specifications &amp; Changes</title>');
    expect(xml).toContain(
      'rel="self" href="https://hongy20.github.io/ctrl-plus-plus/opds/catalog.xml"',
    );
    expect(xml).toContain(
      'rel="start" href="https://hongy20.github.io/ctrl-plus-plus/opds/catalog.xml"',
    );
    expect(xml).toContain(
      'rel="http://opds-spec.org/acquisition" href="https://github.com/hongy20/ctrl-plus-plus/releases/download/specs-2026-12-13-abc1234/ctrl-plus-plus-specs.epub" type="application/epub+zip" length="42000"',
    );
    expect(xml).toContain(
      'Updated 2026-12-13 (commit abc1234) — Part I: 11 specifications; Active changes: 4 active changes.',
    );
  });

  it('rejects non-HTTPS base URLs and non-HTTPS EPUB URLs', () => {
    expect(() =>
      buildOpdsFeed({
        baseUrl: 'http://example.com/opds/',
        bookTitle: 'Ctrl++ Specifications',
        updatedIso: '2026-12-13T00:00:00Z',
        buildDate: '2026-12-13',
        commitSha: 'abc1234',
        specCount: 1,
        changeCount: 0,
      }),
    ).toThrow(/https:\/\//i);

    expect(() =>
      buildOpdsFeed({
        baseUrl: 'https://hongy20.github.io/ctrl-plus-plus/opds/',
        epubUrl: 'http://github.com/hongy20/ctrl-plus-plus/releases/download/v1/book.epub',
        bookTitle: 'Ctrl++ Specifications',
        updatedIso: '2026-12-13T00:00:00Z',
        buildDate: '2026-12-13',
        commitSha: 'abc1234',
        specCount: 1,
        changeCount: 0,
      }),
    ).toThrow(/https:\/\//i);
  });
});
