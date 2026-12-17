import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  assembleBook,
  countTasks,
  loadDefaultBookOrder,
  loadOpenSpecInputs,
  slugToTitle,
} from './assemble.ts';

describe('slugToTitle', () => {
  it('formats kebab-case slugs with technical acronyms', () => {
    expect(slugToTitle('imu-heading-hold')).toBe('IMU Heading Hold');
    expect(slugToTitle('autonomous-u-turn')).toBe('Autonomous U-Turn');
    expect(slugToTitle('openspec-ebook-opds')).toBe('OpenSpec E-Book OPDS');
    expect(slugToTitle('pwa-shell')).toBe('PWA Shell');
  });
});

describe('countTasks', () => {
  it('counts completed and pending task checkboxes while ignoring plain bullets', () => {
    const tasksMd = [
      '# Tasks',
      '',
      '## 1. Setup',
      '- [x] 1.1 First done',
      '- [X] 1.2 Second done',
      '- [ ] 1.3 Pending task',
      '',
      '## Workflow follow-up',
      '- Archive after merge',
      '- Verify on device',
    ].join('\n');

    expect(countTasks(tasksMd)).toEqual({ completed: 2, total: 3 });
  });
});

describe('assembleBook', () => {
  it('orders Part I by book-order manifest and appends unlisted specs alphabetically', () => {
    const result = assembleBook({
      bookOrder: [
        { id: 'beta-spec', title: 'Beta Chapter' },
        { id: 'alpha-spec', title: 'Alpha Chapter' },
      ],
      specs: [
        {
          id: 'zebra-new',
          markdown: '# zebra-new Specification\n\n## Purpose\n\nNew cap.\n\n## Requirements\n\n### Requirement: Z rule\nShall work.\n\n#### Scenario: Z test\n- **WHEN** X\n- **THEN** Y\n',
        },
        {
          id: 'alpha-spec',
          markdown: '# alpha-spec Specification\n\n## Purpose\n\nAlpha desc.\n\n## Requirements\n\n### Requirement: A rule\nShall run.\n\n#### Scenario: A test\n- **WHEN** A\n- **THEN** B\n',
        },
        {
          id: 'beta-spec',
          markdown: '# beta-spec Specification\n\n## Purpose\n\nBeta desc.\n\n## Requirements\n\n### Requirement: B rule\nShall pass.\n\n#### Scenario: B test\n- **WHEN** B\n- **THEN** C\n',
        },
        {
          id: 'aardvark-new',
          markdown: '# aardvark-new Specification\n\n## Purpose\n\nAnother new cap.\n\n## Requirements\n\n### Requirement: Aardvark rule\nShall run.\n\n#### Scenario: Test\n- **WHEN** 1\n- **THEN** 2\n',
        },
      ],
      activeChanges: [],
      buildDate: '2026-12-13',
      commitSha: 'abc1234',
    });

    expect(result.specCount).toBe(4);
    expect(result.changeCount).toBe(0);
    expect(result.implementedCount).toBe(0);
    expect(result.inProgressCount).toBe(0);
    expect(result.proposedCount).toBe(0);

    const betaPos = result.markdown.indexOf('## 1. Beta Chapter {#spec-beta-spec}');
    const alphaPos = result.markdown.indexOf('## 2. Alpha Chapter {#spec-alpha-spec}');
    const aardvarkPos = result.markdown.indexOf('## 3. Aardvark New {#spec-aardvark-new}');
    const zebraPos = result.markdown.indexOf('## 4. Zebra New {#spec-zebra-new}');

    expect(betaPos).toBeGreaterThan(-1);
    expect(alphaPos).toBeGreaterThan(betaPos);
    expect(aardvarkPos).toBeGreaterThan(alphaPos);
    expect(zebraPos).toBeGreaterThan(aardvarkPos);
    expect(result.markdown).toContain('# Part II: Proposed Changes (Not Yet Built) {#part-proposed}');
    expect(result.markdown).toContain('No active proposed changes are currently pending.');
    expect(result.markdown).not.toContain('Part III:');
    expect(result.markdown).not.toContain('## Purpose');
    expect(result.markdown).not.toContain('## Requirements');
    expect(result.markdown).toContain('### Requirement: B rule');
    expect(result.markdown).toContain('#### Scenario: B test');
  });

  it('formats Part II proposed changes with progress, delta badges, and Part I back-links', () => {
    const result = assembleBook({
      bookOrder: [{ id: 'vehicle-driver', title: 'Driving, Braking & Safety' }],
      specs: [
        {
          id: 'vehicle-driver',
          markdown: '# vehicle-driver Specification\n\n## Purpose\n\nCore driving.\n\n## Requirements\n\n### Requirement: Cutoff\nStops below 10%.\n\n#### Scenario: Cut\n- **WHEN** low\n- **THEN** stop\n',
        },
      ],
      activeChanges: [
        {
          id: 'battery-curves',
          proposalMarkdown: [
            '# Proposal',
            '',
            '## Why',
            '',
            'Alkaline packs sag under load.',
            '',
            '## What Changes',
            '',
            '- Add voltage lookup curves.',
            '',
            '## Capabilities',
            '- `vehicle-driver`: modified',
          ].join('\n'),
          tasksMarkdown: '- [ ] 1.1 First task\n- [ ] 1.2 Second task\n',
          deltaSpecs: [
            {
              capabilityId: 'vehicle-driver',
              markdown: [
                '# Spec Delta',
                '',
                '## MODIFIED Requirements',
                '',
                '### Requirement: Cutoff',
                'Uses idle curve.',
                '',
                '#### Scenario: Cut',
                '- **WHEN** idle voltage drops',
                '- **THEN** stop',
                '',
                '## ADDED Requirements',
                '',
                '### Requirement: Curve estimation',
                'Computes percentage.',
                '',
                '#### Scenario: Alkaline curve',
                '- **WHEN** 7.63 V',
                '- **THEN** 50%',
                '',
                '## REMOVED Requirements',
                '',
                '### Requirement: Legacy export',
                '**Reason**: Replaced.',
              ].join('\n'),
            },
          ],
        },
      ],
      buildDate: '2026-12-13',
      commitSha: 'deadbeef',
    });

    expect(result.changeCount).toBe(1);
    expect(result.proposedCount).toBe(1);
    expect(result.markdown).toContain('# Part II: Proposed Changes (Not Yet Built) {#part-proposed}');
    expect(result.markdown).toContain('## [PROPOSED] Battery Curves {#change-battery-curves}');
    expect(result.markdown).toContain('PROPOSED CHANGE — NOT YET BUILT');
    expect(result.markdown).toContain('Progress: 0 of 2 tasks completed.');
    expect(result.markdown).toContain('Alkaline packs sag under load.');
    expect(result.markdown).toContain('*Updates current behavior in [Part I: Driving, Braking & Safety](#spec-vehicle-driver).*');
    expect(result.markdown).toContain('#### [MODIFIES] Requirement: Cutoff');
    expect(result.markdown).toContain('#### [ADDS] Requirement: Curve estimation');
    expect(result.markdown).toContain('#### [REMOVES] Requirement: Legacy export');
    expect(result.markdown).toContain('**Scenario: Alkaline curve**\n\n- **WHEN** 7.63 V');
    expect(result.markdown).not.toContain('## Capabilities');
  });

  it('separates implemented, in-progress, and proposed changes across Parts II, III, and IV', () => {
    const result = assembleBook({
      bookOrder: [],
      specs: [],
      activeChanges: [
        {
          id: 'done-feature',
          proposalMarkdown: '# Proposal\n\n## Why\n\nShipped.\n',
          tasksMarkdown: '- [x] 1.1 Task A\n- [x] 1.2 Task B\n',
          deltaSpecs: [],
        },
        {
          id: 'wip-feature',
          proposalMarkdown: '# Proposal\n\n## Why\n\nBuilding.\n',
          tasksMarkdown: '- [x] 1.1 Task A\n- [ ] 1.2 Task B\n',
          deltaSpecs: [],
        },
        {
          id: 'future-feature',
          proposalMarkdown: '# Proposal\n\n## Why\n\nPlanned.\n',
          tasksMarkdown: '- [ ] 1.1 Task A\n- [ ] 1.2 Task B\n',
          deltaSpecs: [],
        },
        {
          id: 'draft-feature',
          proposalMarkdown: '# Proposal\n\n## Why\n\nDrafting.\n',
          tasksMarkdown: '',
          deltaSpecs: [],
        },
      ],
      buildDate: '2026-12-13',
      commitSha: 'abc1234',
    });

    expect(result.changeCount).toBe(4);
    expect(result.implementedCount).toBe(1);
    expect(result.inProgressCount).toBe(1);
    expect(result.proposedCount).toBe(2);

    const partII = result.markdown.indexOf('# Part II: Implemented Changes (Awaiting Archive) {#part-implemented}');
    const partIII = result.markdown.indexOf('# Part III: In-Progress Changes (Partially Built) {#part-in-progress}');
    const partIV = result.markdown.indexOf('# Part IV: Proposed Changes (Not Yet Built) {#part-proposed}');

    expect(partII).toBeGreaterThan(-1);
    expect(partIII).toBeGreaterThan(partII);
    expect(partIV).toBeGreaterThan(partIII);

    expect(result.markdown).toContain('## [IMPLEMENTED] Done Feature {#change-done-feature}');
    expect(result.markdown).toContain('<strong>IMPLEMENTED — AWAITING ARCHIVE</strong><br/>Progress: 2 of 2 tasks completed.');
    expect(result.markdown).toContain('## [IN PROGRESS] Wip Feature {#change-wip-feature}');
    expect(result.markdown).toContain('<strong>IN PROGRESS — PARTIALLY BUILT</strong><br/>Progress: 1 of 2 tasks completed.');
    expect(result.markdown).toContain('## [PROPOSED] Future Feature {#change-future-feature}');
    expect(result.markdown).toContain('## [PROPOSED] Draft Feature {#change-draft-feature}');
    expect(result.markdown).toContain('Progress: planning in review.');
  });

  it('omits empty intermediate parts and renumbers remaining active parts sequentially', () => {
    const wipAndProposed = assembleBook({
      bookOrder: [],
      specs: [],
      activeChanges: [
        {
          id: 'wip-change',
          proposalMarkdown: '',
          tasksMarkdown: '- [x] 1.1 Done\n- [ ] 1.2 Pending\n',
          deltaSpecs: [],
        },
        {
          id: 'new-change',
          proposalMarkdown: '',
          tasksMarkdown: '- [ ] 1.1 Pending\n',
          deltaSpecs: [],
        },
      ],
      buildDate: '2026-12-13',
      commitSha: 'abc1234',
    });

    expect(wipAndProposed.markdown).not.toContain('Implemented Changes');
    expect(wipAndProposed.markdown).toContain('# Part II: In-Progress Changes (Partially Built) {#part-in-progress}');
    expect(wipAndProposed.markdown).toContain('# Part III: Proposed Changes (Not Yet Built) {#part-proposed}');
    expect(wipAndProposed.markdown).not.toContain('Part IV:');

    const onlyImplemented = assembleBook({
      bookOrder: [],
      specs: [],
      activeChanges: [
        {
          id: 'ready-change',
          proposalMarkdown: '',
          tasksMarkdown: '- [x] 1.1 Done\n',
          deltaSpecs: [],
        },
      ],
      buildDate: '2026-12-13',
      commitSha: 'abc1234',
    });

    expect(onlyImplemented.markdown).toContain('# Part II: Implemented Changes (Awaiting Archive) {#part-implemented}');
    expect(onlyImplemented.markdown).not.toContain('In-Progress Changes');
    expect(onlyImplemented.markdown).not.toContain('Proposed Changes');
  });

  it('includes Glossary between Introduction and Part I, strips duplicate H1, and demotes H2 to H3', () => {
    const result = assembleBook({
      bookOrder: [{ id: 'lwp-transport', title: 'Bluetooth Hub Connection' }],
      specs: [
        {
          id: 'lwp-transport',
          markdown: '# lwp-transport Specification\n\n## Purpose\n\nTransport.\n\n## Requirements\n\n### Requirement: Connect\nShall connect.\n\n#### Scenario: Link\n- **WHEN** connect\n- **THEN** ok\n',
        },
      ],
      activeChanges: [],
      glossaryMarkdown: [
        '# Glossary',
        '',
        '<!-- comment -->',
        '',
        '## Commands',
        '',
        '- **Ordinary command:** Normal command.',
        '',
        '### Safety',
        '',
        '- **Watchdog:** 1000 ms timer.',
      ].join('\n'),
      buildDate: '2026-12-17',
      commitSha: 'abc1234',
    });

    const introIdx = result.markdown.indexOf('# Introduction {#introduction}');
    const glossaryIdx = result.markdown.indexOf('# Glossary {#glossary}');
    const partIIdx = result.markdown.indexOf('# Part I: Current Behavior {#part-current}');
    const glossaryBulletIdx = result.markdown.indexOf('- **Glossary:**');
    const partIBulletIdx = result.markdown.indexOf('- **Part I — Current Behavior');

    expect(introIdx).toBeGreaterThan(-1);
    expect(glossaryIdx).toBeGreaterThan(introIdx);
    expect(partIIdx).toBeGreaterThan(glossaryIdx);
    expect(glossaryBulletIdx).toBeGreaterThan(-1);
    expect(partIBulletIdx).toBeGreaterThan(glossaryBulletIdx);
    expect(result.markdown).not.toMatch(/^# Glossary$/m);
    expect(result.markdown).not.toMatch(/^## Commands$/m);
    expect(result.markdown).toMatch(/^### Commands$/m);
    expect(result.markdown).toMatch(/^### Safety$/m);
    expect(result.markdown).not.toContain('<!-- comment -->');
  });

  it('omits Glossary chapter and intro bullet when glossaryMarkdown is absent or blank', () => {
    const baseOptions = {
      bookOrder: [],
      specs: [],
      activeChanges: [],
      buildDate: '2026-12-17',
      commitSha: 'abc1234',
    };

    const withoutGlossary = assembleBook(baseOptions);
    expect(withoutGlossary.markdown).not.toContain('# Glossary');
    expect(withoutGlossary.markdown).not.toContain('**Glossary:**');

    const blankGlossary = assembleBook({
      ...baseOptions,
      glossaryMarkdown: '# Glossary\n\n<!-- empty -->\n   \n',
    });
    expect(blankGlossary.markdown).not.toContain('# Glossary');
    expect(blankGlossary.markdown).not.toContain('**Glossary:**');
  });
});

describe('epub.css', () => {
  it('disables default TOC list markers and paragraph first-line indentation', () => {
    const cssPath = join(dirname(fileURLToPath(import.meta.url)), 'epub.css');
    const css = readFileSync(cssPath, 'utf8');

    expect(css).toMatch(/p\s*\{[^}]*text-indent:\s*0\s*;/);
    expect(css).toMatch(/ol\.toc\s*\{[^}]*list-style-type:\s*none\s*;/);
  });
});

describe('loadOpenSpecInputs', () => {
  it('excludes archive, design.md, and raw task items from assembled book', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'opds-assemble-'));
    try {
      mkdirSync(join(tempRoot, 'openspec', 'specs', 'sample-cap'), { recursive: true });
      mkdirSync(join(tempRoot, 'openspec', 'changes', 'archive', '2026-01-01-old-change'), {
        recursive: true,
      });
      mkdirSync(join(tempRoot, 'openspec', 'changes', 'new-feature', 'specs', 'new-feature'), {
        recursive: true,
      });
      mkdirSync(join(tempRoot, 'scripts', 'opds'), { recursive: true });

      writeFileSync(
        join(tempRoot, 'scripts', 'opds', 'book-order.json'),
        JSON.stringify([{ id: 'sample-cap', title: 'Sample Capability' }]),
      );
      writeFileSync(
        join(tempRoot, 'openspec', 'specs', 'sample-cap', 'spec.md'),
        '# sample-cap Specification\n\n## Purpose\n\nSample.\n\n## Requirements\n\n### Requirement: R1\nMust work.\n\n#### Scenario: S1\n- **WHEN** X\n- **THEN** Y\n',
      );
      writeFileSync(
        join(tempRoot, 'openspec', 'changes', 'archive', '2026-01-01-old-change', 'proposal.md'),
        '# Proposal\n\n## Why\n\nSECRET_ARCHIVED_TEXT\n',
      );
      writeFileSync(
        join(tempRoot, 'openspec', 'changes', 'new-feature', 'proposal.md'),
        '# Proposal\n\n## Why\n\nVisible motivation.\n\n## What Changes\n\n- Visible summary.\n',
      );
      writeFileSync(
        join(tempRoot, 'openspec', 'changes', 'new-feature', 'design.md'),
        '# Design\n\nSECRET_INTERNAL_DESIGN_ONLY\n',
      );
      writeFileSync(
        join(tempRoot, 'openspec', 'changes', 'new-feature', 'tasks.md'),
        '- [x] 1.1 SECRET_TASK_CHECKLIST_ITEM\n- [ ] 1.2 SECOND_TASK_ITEM\n',
      );
      writeFileSync(
        join(tempRoot, 'openspec', 'changes', 'new-feature', 'specs', 'new-feature', 'spec.md'),
        '# Spec Delta\n\n## Purpose\n\nAdds new feature.\n\n## ADDED Requirements\n\n### Requirement: Feature\nShall work.\n\n#### Scenario: Basic\n- **WHEN** used\n- **THEN** succeeds\n',
      );

      const inputs = loadOpenSpecInputs(tempRoot);
      const book = assembleBook({ ...inputs, buildDate: '2026-12-13', commitSha: '1234567' });

      expect(book.specCount).toBe(1);
      expect(book.changeCount).toBe(1);
      expect(book.inProgressCount).toBe(1);
      expect(book.markdown).toContain('## [IN PROGRESS] New Feature {#change-new-feature}');
      expect(book.markdown).toContain('Visible motivation.');
      expect(book.markdown).toContain('Progress: 1 of 2 tasks completed.');
      expect(book.markdown).not.toContain('SECRET_ARCHIVED_TEXT');
      expect(book.markdown).not.toContain('SECRET_INTERNAL_DESIGN_ONLY');
      expect(book.markdown).not.toContain('SECRET_TASK_CHECKLIST_ITEM');
      expect(inputs.glossaryMarkdown).toBeUndefined();
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('loads openspec/glossary.md when present', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'opds-glossary-'));
    try {
      mkdirSync(join(tempRoot, 'openspec', 'specs'), { recursive: true });
      mkdirSync(join(tempRoot, 'scripts', 'opds'), { recursive: true });
      writeFileSync(join(tempRoot, 'scripts', 'opds', 'book-order.json'), '[]');
      writeFileSync(
        join(tempRoot, 'openspec', 'glossary.md'),
        '# Glossary\n\n### Terms\n\n- **Hub:** LEGO Technic Hub.\n',
      );

      const inputs = loadOpenSpecInputs(tempRoot);
      const book = assembleBook({ ...inputs, buildDate: '2026-12-17', commitSha: '1234567' });

      expect(inputs.glossaryMarkdown).toContain('LEGO Technic Hub');
      expect(book.markdown).toContain('# Glossary {#glossary}');
      expect(book.markdown).toContain('- **Hub:** LEGO Technic Hub.');
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});

describe('loadDefaultBookOrder', () => {
  it('places calibration, ruler, session, and driver immediately after lwp-transport', () => {
    const order = loadDefaultBookOrder();
    expect(order.slice(0, 5).map((entry) => entry.id)).toEqual([
      'lwp-transport',
      'vehicle-calibration',
      'calibration-ui-controls',
      'vehicle-session',
      'vehicle-driver',
    ]);
  });
});
