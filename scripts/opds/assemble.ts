import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface BookOrderEntry {
  readonly id: string;
  readonly title: string;
}

export interface MergedSpecInput {
  readonly id: string;
  readonly markdown: string;
}

export interface DeltaSpecInput {
  readonly capabilityId: string;
  readonly markdown: string;
}

export interface ActiveChangeInput {
  readonly id: string;
  readonly proposalMarkdown: string;
  readonly tasksMarkdown: string;
  readonly deltaSpecs: readonly DeltaSpecInput[];
}

export interface AssembleBookOptions {
  readonly specs: readonly MergedSpecInput[];
  readonly activeChanges: readonly ActiveChangeInput[];
  readonly bookOrder: readonly BookOrderEntry[];
  readonly glossaryMarkdown?: string;
  readonly buildDate: string;
  readonly commitSha: string;
}

export type ActiveChangeStatus = 'implemented' | 'in-progress' | 'proposed';

export interface AssembledBook {
  readonly markdown: string;
  readonly title: string;
  readonly specCount: number;
  readonly changeCount: number;
  readonly implementedCount: number;
  readonly inProgressCount: number;
  readonly proposedCount: number;
}

const ACRONYMS = new Map<string, string>([
  ['ble', 'BLE'],
  ['ci', 'CI'],
  ['cd', 'CD'],
  ['ebook', 'E-Book'],
  ['estop', 'E-Stop'],
  ['imu', 'IMU'],
  ['led', 'LED'],
  ['lwp', 'LWP'],
  ['opds', 'OPDS'],
  ['openspec', 'OpenSpec'],
  ['pr', 'PR'],
  ['pwa', 'PWA'],
  ['ui', 'UI'],
  ['uturn', 'U-Turn'],
]);

export function slugToTitle(slug: string): string {
  const parts = slug.split(/[-_/]+/).filter((part) => part.length > 0);
  const words = parts.map((part, index) => {
    const lower = part.toLowerCase();
    if (lower === 'u' && parts[index + 1]?.toLowerCase() === 'turn') {
      return 'U';
    }
    const acronym = ACRONYMS.get(lower);
    if (acronym) return acronym;
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  });
  return words.join(' ').replace(/\bU Turn\b/g, 'U-Turn');
}

export function countTasks(tasksMarkdown: string): {
  readonly completed: number;
  readonly total: number;
} {
  let completed = 0;
  let total = 0;
  for (const line of tasksMarkdown.split(/\r?\n/)) {
    const match = line.match(/^\s*-\s+\[([^\]]*)\]/);
    if (!match) continue;
    total += 1;
    if (/^\s*[xX]\s*$/.test(match[1])) {
      completed += 1;
    }
  }
  return { completed, total };
}

function stripHtmlComments(markdown: string): string {
  return markdown.replace(/<!--[\s\S]*?-->/g, '').trim();
}

function formatGlossaryBody(markdown: string): string {
  const lines = stripHtmlComments(markdown).split(/\r?\n/);
  const out: string[] = [];

  for (const line of lines) {
    if (/^#\s+/.test(line)) continue;
    const h2Match = line.match(/^##\s+(.+)$/);
    if (h2Match) {
      out.push(`### ${h2Match[1].trim()}`);
      continue;
    }
    out.push(line);
  }

  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function extractLevel2Section(markdown: string, headingName: string): string {
  const lines = stripHtmlComments(markdown).split(/\r?\n/);
  const headingPattern = new RegExp(`^##\\s+${headingName}\\s*$`, 'i');
  let capturing = false;
  const collected: string[] = [];

  for (const line of lines) {
    if (/^##\s+/.test(line)) {
      if (capturing) break;
      if (headingPattern.test(line.trim())) {
        capturing = true;
      }
      continue;
    }
    if (capturing) {
      collected.push(line);
    }
  }

  return collected.join('\n').trim();
}

function formatMergedSpecBody(markdown: string): string {
  const lines = stripHtmlComments(markdown).split(/\r?\n/);
  const out: string[] = [];

  for (const line of lines) {
    if (/^#\s+/.test(line)) continue;
    if (/^##\s+Purpose\s*$/i.test(line)) continue;
    if (/^##\s+Requirements\s*$/i.test(line)) continue;

    const reqMatch = line.match(/^###\s+Requirement:\s*(.+)$/);
    if (reqMatch) {
      out.push(`### Requirement: ${reqMatch[1].trim()}`);
      continue;
    }

    const scenMatch = line.match(/^####\s+Scenario:\s*(.+)$/);
    if (scenMatch) {
      out.push(`#### Scenario: ${scenMatch[1].trim()}`);
      continue;
    }

    out.push(line);
  }

  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function formatDeltaSpecBody(markdown: string): string {
  const lines = stripHtmlComments(markdown).split(/\r?\n/);
  const out: string[] = [];
  let sectionKind: 'ADDED' | 'MODIFIED' | 'REMOVED' | 'RENAMED' | 'PURPOSE' | 'OTHER' = 'OTHER';

  for (const line of lines) {
    if (/^#\s+/.test(line)) continue;
    if (/^##\s+Purpose\s*$/i.test(line)) {
      sectionKind = 'PURPOSE';
      continue;
    }
    if (/^##\s+ADDED\s+Requirements\s*$/i.test(line)) {
      sectionKind = 'ADDED';
      continue;
    }
    if (/^##\s+MODIFIED\s+Requirements\s*$/i.test(line)) {
      sectionKind = 'MODIFIED';
      continue;
    }
    if (/^##\s+REMOVED\s+Requirements\s*$/i.test(line)) {
      sectionKind = 'REMOVED';
      continue;
    }
    if (/^##\s+RENAMED\s+Requirements\s*$/i.test(line)) {
      sectionKind = 'RENAMED';
      out.push('#### [RENAMES] Renamed Requirements');
      continue;
    }

    const reqMatch = line.match(/^###\s+Requirement:\s*(.+)$/);
    if (reqMatch) {
      const badge =
        sectionKind === 'ADDED'
          ? '[ADDS]'
          : sectionKind === 'MODIFIED'
            ? '[MODIFIES]'
            : sectionKind === 'REMOVED'
              ? '[REMOVES]'
              : '[DELTA]';
      out.push(`#### ${badge} Requirement: ${reqMatch[1].trim()}`);
      continue;
    }

    const scenMatch = line.match(/^####\s+Scenario:\s*(.+)$/);
    if (scenMatch) {
      out.push('', `**Scenario: ${scenMatch[1].trim()}**`, '');
      continue;
    }

    out.push(line);
  }

  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

interface ClassifiedActiveChange {
  readonly change: ActiveChangeInput;
  readonly status: ActiveChangeStatus;
  readonly completed: number;
  readonly total: number;
}

interface ActiveBookPart {
  readonly roman: string;
  readonly anchor: string;
  readonly headingTitle: string;
  readonly introTitle: string;
  readonly introCountLabel: string;
  readonly introDescription: string;
  readonly items: readonly ClassifiedActiveChange[];
}

const ACTIVE_PART_NUMERALS = ['II', 'III', 'IV'] as const;

const CHANGE_STATUS_META: Record<
  ActiveChangeStatus,
  { readonly prefix: string; readonly bannerTitle: string }
> = {
  implemented: {
    prefix: '[IMPLEMENTED]',
    bannerTitle: 'IMPLEMENTED — AWAITING ARCHIVE',
  },
  'in-progress': {
    prefix: '[IN PROGRESS]',
    bannerTitle: 'IN PROGRESS — PARTIALLY BUILT',
  },
  proposed: {
    prefix: '[PROPOSED]',
    bannerTitle: 'PROPOSED CHANGE — NOT YET BUILT',
  },
};

function classifyActiveChange(change: ActiveChangeInput): ClassifiedActiveChange {
  const { completed, total } = countTasks(change.tasksMarkdown);
  if (total > 0 && completed === total) {
    return { change, status: 'implemented', completed, total };
  }
  if (total > 0 && completed > 0 && completed < total) {
    return { change, status: 'in-progress', completed, total };
  }
  return { change, status: 'proposed', completed, total };
}

function formatCountLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

function formatActiveChangeChapter(
  entry: ClassifiedActiveChange,
  partITitleById: ReadonlyMap<string, string>,
): string {
  const { change, status, completed, total } = entry;
  const meta = CHANGE_STATUS_META[status];
  const changeTitle = slugToTitle(change.id);
  const statusText =
    total > 0 ? `Progress: ${completed} of ${total} tasks completed.` : 'Progress: planning in review.';

  const whyText = extractLevel2Section(change.proposalMarkdown, 'Why');
  const whatText = extractLevel2Section(change.proposalMarkdown, 'What Changes');

  const changeBlocks: string[] = [
    `## ${meta.prefix} ${changeTitle} {#change-${change.id}}`,
    '',
    '<div class="proposed-notice">',
    `<strong>${meta.bannerTitle}</strong><br/>${statusText}`,
    '</div>',
  ];

  if (whyText || whatText) {
    changeBlocks.push('', '### Overview');
    if (whyText) {
      changeBlocks.push('', '**Why**', '', whyText);
    }
    if (whatText) {
      changeBlocks.push('', '**What Changes**', '', whatText);
    }
  }

  const sortedDeltas = change.deltaSpecs
    .slice()
    .sort((a, b) => a.capabilityId.localeCompare(b.capabilityId));

  for (const delta of sortedDeltas) {
    const partITitle = partITitleById.get(delta.capabilityId);
    const capHeading = partITitle ?? slugToTitle(delta.capabilityId);
    const deltaBody = formatDeltaSpecBody(delta.markdown);

    changeBlocks.push('', `### ${capHeading}`);
    if (partITitle) {
      changeBlocks.push(
        '',
        `*Updates current behavior in [Part I: ${partITitle}](#spec-${delta.capabilityId}).*`,
      );
    }
    if (deltaBody) {
      changeBlocks.push('', deltaBody);
    }
  }

  return changeBlocks.join('\n');
}

export function assembleBook(options: AssembleBookOptions): AssembledBook {
  const { specs, activeChanges, bookOrder, buildDate, commitSha } = options;

  const specById = new Map<string, MergedSpecInput>();
  for (const spec of specs) {
    specById.set(spec.id, spec);
  }

  const orderedSpecs: { readonly id: string; readonly title: string; readonly markdown: string }[] = [];
  const seenSpecIds = new Set<string>();

  for (const entry of bookOrder) {
    const spec = specById.get(entry.id);
    if (spec && !seenSpecIds.has(entry.id)) {
      orderedSpecs.push({ id: entry.id, title: entry.title, markdown: spec.markdown });
      seenSpecIds.add(entry.id);
    }
  }

  const remainingSpecs = specs
    .filter((spec) => !seenSpecIds.has(spec.id))
    .slice()
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const spec of remainingSpecs) {
    orderedSpecs.push({ id: spec.id, title: slugToTitle(spec.id), markdown: spec.markdown });
    seenSpecIds.add(spec.id);
  }

  const partITitleById = new Map<string, string>();
  for (const spec of orderedSpecs) {
    partITitleById.set(spec.id, spec.title);
  }

  const sortedChanges = activeChanges
    .slice()
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(classifyActiveChange);

  const implementedChanges = sortedChanges.filter((item) => item.status === 'implemented');
  const inProgressChanges = sortedChanges.filter((item) => item.status === 'in-progress');
  const proposedChanges = sortedChanges.filter((item) => item.status === 'proposed');

  const activeParts: ActiveBookPart[] = [];
  if (implementedChanges.length > 0) {
    activeParts.push({
      roman: ACTIVE_PART_NUMERALS[activeParts.length],
      anchor: 'part-implemented',
      headingTitle: 'Implemented Changes (Awaiting Archive)',
      introTitle: 'Implemented Changes',
      introCountLabel: formatCountLabel(implementedChanges.length, 'change', 'changes'),
      introDescription: 'Completed changes awaiting OpenSpec archive.',
      items: implementedChanges,
    });
  }
  if (inProgressChanges.length > 0) {
    activeParts.push({
      roman: ACTIVE_PART_NUMERALS[activeParts.length],
      anchor: 'part-in-progress',
      headingTitle: 'In-Progress Changes (Partially Built)',
      introTitle: 'In-Progress Changes',
      introCountLabel: formatCountLabel(inProgressChanges.length, 'change', 'changes'),
      introDescription: 'Partially built changes currently under active implementation.',
      items: inProgressChanges,
    });
  }
  if (proposedChanges.length > 0 || sortedChanges.length === 0) {
    activeParts.push({
      roman: ACTIVE_PART_NUMERALS[activeParts.length],
      anchor: 'part-proposed',
      headingTitle: 'Proposed Changes (Not Yet Built)',
      introTitle: 'Proposed Changes',
      introCountLabel: formatCountLabel(proposedChanges.length, 'active proposal', 'active proposals'),
      introDescription: 'Planned additions and modifications not yet built or merged into the app.',
      items: proposedChanges,
    });
  }

  const title = 'Ctrl++ Specifications';
  const sections: string[] = [];

  const glossaryBody = options.glossaryMarkdown ? formatGlossaryBody(options.glossaryMarkdown) : '';

  const introBullets: string[] = [];
  if (glossaryBody.length > 0) {
    introBullets.push(
      '- **Glossary:** Shared definitions of key terms used throughout the specifications.',
    );
  }
  introBullets.push(
    `- **Part I — Current Behavior (${formatCountLabel(orderedSpecs.length, 'specification', 'specifications')}):** Shipped system capabilities and behavioral rules currently active on \`main\`.`,
  );
  for (const part of activeParts) {
    introBullets.push(
      `- **Part ${part.roman} — ${part.introTitle} (${part.introCountLabel}):** ${part.introDescription}`,
    );
  }

  sections.push(
    [
      '# Introduction {#introduction}',
      '',
      `Built on **${buildDate}** from documentation commit \`${commitSha}\`.`,
      '',
      'This book is compiled directly from the Ctrl++ OpenSpec documentation repository as the single source of truth:',
      '',
      ...introBullets,
    ].join('\n'),
  );

  if (glossaryBody.length > 0) {
    sections.push(['# Glossary {#glossary}', '', glossaryBody].join('\n'));
  }

  sections.push('# Part I: Current Behavior {#part-current}');

  if (orderedSpecs.length === 0) {
    sections.push('No merged specifications are currently present.');
  } else {
    orderedSpecs.forEach((spec, index) => {
      const chapterNum = index + 1;
      const body = formatMergedSpecBody(spec.markdown);
      sections.push([`## ${chapterNum}. ${spec.title} {#spec-${spec.id}}`, '', body].join('\n'));
    });
  }

  for (const part of activeParts) {
    sections.push(`# Part ${part.roman}: ${part.headingTitle} {#${part.anchor}}`);
    if (part.items.length === 0) {
      sections.push('No active proposed changes are currently pending.');
    } else {
      for (const item of part.items) {
        sections.push(formatActiveChangeChapter(item, partITitleById));
      }
    }
  }

  return {
    markdown: `${sections.join('\n\n')}\n`,
    title,
    specCount: orderedSpecs.length,
    changeCount: sortedChanges.length,
    implementedCount: implementedChanges.length,
    inProgressCount: inProgressChanges.length,
    proposedCount: proposedChanges.length,
  };
}

function collectSpecFiles(dir: string, prefix = ''): MergedSpecInput[] {
  if (!existsSync(dir)) return [];
  const results: MergedSpecInput[] = [];

  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
    const entryDir = join(dir, entry.name);
    const specPath = join(entryDir, 'spec.md');
    if (existsSync(specPath)) {
      results.push({
        id: nextPrefix,
        markdown: readFileSync(specPath, 'utf8'),
      });
    } else {
      results.push(...collectSpecFiles(entryDir, nextPrefix));
    }
  }

  return results;
}

export function loadDefaultBookOrder(bookOrderPath?: string): readonly BookOrderEntry[] {
  const path = bookOrderPath ?? new URL('./book-order.json', import.meta.url);
  const raw = readFileSync(path, 'utf8');
  return JSON.parse(raw) as BookOrderEntry[];
}

export function loadOpenSpecInputs(repoRoot: string): {
  readonly specs: readonly MergedSpecInput[];
  readonly activeChanges: readonly ActiveChangeInput[];
  readonly bookOrder: readonly BookOrderEntry[];
  readonly glossaryMarkdown?: string;
} {
  const openspecDir = join(repoRoot, 'openspec');
  const specs = collectSpecFiles(join(openspecDir, 'specs'));
  const glossaryPath = join(openspecDir, 'glossary.md');
  const glossaryMarkdown = existsSync(glossaryPath) ? readFileSync(glossaryPath, 'utf8') : undefined;
  const changesDir = join(openspecDir, 'changes');
  const activeChanges: ActiveChangeInput[] = [];

  if (existsSync(changesDir)) {
    for (const entry of readdirSync(changesDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === 'archive') continue;
      const changeDir = join(changesDir, entry.name);
      const proposalPath = join(changeDir, 'proposal.md');
      const tasksPath = join(changeDir, 'tasks.md');
      const deltaDir = join(changeDir, 'specs');

      const proposalMarkdown = existsSync(proposalPath) ? readFileSync(proposalPath, 'utf8') : '';
      const tasksMarkdown = existsSync(tasksPath) ? readFileSync(tasksPath, 'utf8') : '';
      const deltaSpecs = collectSpecFiles(deltaDir).map((item) => ({
        capabilityId: item.id,
        markdown: item.markdown,
      }));

      activeChanges.push({
        id: entry.name,
        proposalMarkdown,
        tasksMarkdown,
        deltaSpecs,
      });
    }
  }

  const bookOrder = loadDefaultBookOrder(join(repoRoot, 'scripts', 'opds', 'book-order.json'));
  return { specs, activeChanges, bookOrder, glossaryMarkdown };
}
