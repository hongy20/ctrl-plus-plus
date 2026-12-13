import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assembleBook,
  countTasks,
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

    const betaPos = result.markdown.indexOf('## 1. Beta Chapter {#spec-beta-spec}');
    const alphaPos = result.markdown.indexOf('## 2. Alpha Chapter {#spec-alpha-spec}');
    const aardvarkPos = result.markdown.indexOf('## 3. Aardvark New {#spec-aardvark-new}');
    const zebraPos = result.markdown.indexOf('## 4. Zebra New {#spec-zebra-new}');

    expect(betaPos).toBeGreaterThan(-1);
    expect(alphaPos).toBeGreaterThan(betaPos);
    expect(aardvarkPos).toBeGreaterThan(alphaPos);
    expect(zebraPos).toBeGreaterThan(aardvarkPos);
    expect(result.markdown).toContain('No active proposed changes are currently pending.');
    expect(result.markdown).not.toContain('### Requirement:');
    expect(result.markdown).not.toContain('#### Scenario:');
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
          tasksMarkdown: '- [x] 1.1 Done\n- [ ] 1.2 Pending\n',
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
    expect(result.markdown).toContain('## [PROPOSED] Battery Curves {#change-battery-curves}');
    expect(result.markdown).toContain('PROPOSED CHANGE — NOT YET BUILT');
    expect(result.markdown).toContain('Progress: 1 of 2 tasks completed.');
    expect(result.markdown).toContain('Alkaline packs sag under load.');
    expect(result.markdown).toContain('*Updates current behavior in [Part I: Driving, Braking & Safety](#spec-vehicle-driver).*');
    expect(result.markdown).toContain('#### [MODIFIES] Cutoff');
    expect(result.markdown).toContain('#### [ADDS] Curve estimation');
    expect(result.markdown).toContain('#### [REMOVES] Legacy export');
    expect(result.markdown).toContain('**Scenario: Alkaline curve**\n\n- **WHEN** 7.63 V');
    expect(result.markdown).not.toContain('## Capabilities');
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
      expect(book.markdown).toContain('Visible motivation.');
      expect(book.markdown).toContain('Progress: 1 of 2 tasks completed.');
      expect(book.markdown).not.toContain('SECRET_ARCHIVED_TEXT');
      expect(book.markdown).not.toContain('SECRET_INTERNAL_DESIGN_ONLY');
      expect(book.markdown).not.toContain('SECRET_TASK_CHECKLIST_ITEM');
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
