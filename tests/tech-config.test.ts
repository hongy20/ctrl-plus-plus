import { describe, it, expect } from 'vitest';
import { ESLint } from 'eslint';
import { build } from 'vite';
import * as fs from 'node:fs';
import * as path from 'node:path';

describe('Technical Configuration & CI/CD Spec Conformance', () => {
  const rootDir = path.resolve(__dirname, '..');

  it('declares Node.js runtime version in package.json engines synced with @types/node and configures coverage test script', () => {
    const pkgPath = path.join(rootDir, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8')) as {
      engines?: { node?: string };
      scripts?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };

    expect(pkg.engines?.node).toBe('>=26.0.0');
    expect(pkg.scripts?.test).toBe('vitest run --coverage');
    expect(pkg.devDependencies?.['@vitest/coverage-v8']).toBeDefined();

    const engineMajor = pkg.engines?.node?.match(/\d+/)?.[0];
    const typesNodeMajor = pkg.devDependencies?.['@types/node']?.match(/\d+/)?.[0];
    expect(engineMajor).toBeDefined();
    expect(engineMajor).toBe(typesNodeMajor);
  });

  it('configures GitHub Actions CI/CD without markdown line caps and with GitHub Pages deployment', () => {
    const ciCdPath = path.join(rootDir, '.github', 'workflows', 'ci-cd.yml');
    expect(fs.existsSync(ciCdPath)).toBe(true);

    const ciCdContent = fs.readFileSync(ciCdPath, 'utf-8');
    expect(ciCdContent).toContain("node-version-file: 'package.json'");
    expect(ciCdContent).not.toContain("node-version: 'lts/*'");
    expect(ciCdContent).not.toContain('wc -l');
    expect(ciCdContent).not.toContain('Enforce Markdown Line Caps');

    expect(ciCdContent).toContain('npm ci');
    expect(ciCdContent).toContain('npm run lint');
    expect(ciCdContent).toContain('npm test');
    expect(ciCdContent).toContain('npm run build');

    expect(ciCdContent).toContain('pages: write');
    expect(ciCdContent).toContain('id-token: write');
    expect(ciCdContent).toContain('actions/upload-pages-artifact@v4');
    expect(ciCdContent).toContain('actions/configure-pages@v5');
    expect(ciCdContent).toContain('actions/deploy-pages@v4');
    expect(ciCdContent).toContain('name: github-pages');
  });

  it('configures Vitest v8 coverage thresholds >= 80% across src/', () => {
    const vitestConfigPath = path.join(rootDir, 'vitest.config.ts');
    expect(fs.existsSync(vitestConfigPath)).toBe(true);

    const content = fs.readFileSync(vitestConfigPath, 'utf-8');
    expect(content).toContain("provider: 'v8'");
    expect(content).toContain("'src/**/*.{ts,tsx}'");
    expect(content).toContain('lines: 80');
    expect(content).toContain('functions: 80');
    expect(content).toContain('branches: 80');
    expect(content).toContain('statements: 80');
  });

  it('enforces ESLint architectural import boundaries and const-tuple union rules', async () => {
    const eslint = new ESLint({ cwd: rootDir });

    const lintRuleIds = async (code: string, relPath: string): Promise<string[]> => {
      const results = await eslint.lintText(code, {
        filePath: path.join(rootDir, relPath),
      });
      return results.flatMap((r) => r.messages.map((m) => m.ruleId ?? 'unknown'));
    };

    expect(
      await lintRuleIds("import { encodeStartSpeed } from '../lwp/codec';\nvoid encodeStartSpeed;\n", 'src/components/DriveTab.tsx'),
    ).toContain('no-restricted-imports');

    expect(
      await lintRuleIds("import { WebBleHubAdapter } from './lwp/adapter';\nvoid WebBleHubAdapter;\n", 'src/App.tsx'),
    ).toContain('no-restricted-imports');

    expect(
      await lintRuleIds("import { calibrate } from '../driver/calibration';\nvoid calibrate;\n", 'src/hooks/use-vehicle-driver.ts'),
    ).toContain('no-restricted-imports');

    expect(
      await lintRuleIds("import { VehicleDriver } from '../driver/vehicle-driver';\nvoid VehicleDriver;\n", 'src/core/catalog.ts'),
    ).toContain('no-restricted-imports');

    expect(
      await lintRuleIds("import { VehicleDriver } from '../driver/vehicle-driver';\nvoid VehicleDriver;\n", 'src/lwp/codec.ts'),
    ).toContain('no-restricted-imports');

    expect(
      await lintRuleIds("import { DriveTab } from '../components/DriveTab';\nvoid DriveTab;\n", 'src/driver/vehicle-driver.ts'),
    ).toContain('no-restricted-imports');

    expect(
      await lintRuleIds(
        "import { WebBleHubAdapter } from './lwp/adapter';\nimport { VehicleDriver } from './driver/vehicle-driver';\nvoid WebBleHubAdapter;\nvoid VehicleDriver;\n",
        'src/main.tsx',
      ),
    ).not.toContain('no-restricted-imports');

    expect(
      await lintRuleIds('export enum BadEnum { A = 1 }\n', 'src/core/contracts.ts'),
    ).toContain('no-restricted-syntax');

    expect(
      await lintRuleIds("export const BAD: readonly string[] = ['a'] as const;\n", 'src/core/contracts.ts'),
    ).toContain('no-restricted-syntax');
  });

  it('configures Vite base path, host, and generates valid PWA manifest', async () => {
    const viteConfigPath = path.join(rootDir, 'vite.config.ts');
    const viteConfigContent = fs.readFileSync(viteConfigPath, 'utf-8');

    expect(viteConfigContent).toContain("base: '/ctrl-plus-plus/'");
    expect(viteConfigContent).toContain('host: true');
    expect(viteConfigContent).toContain("display: 'standalone'");
    expect(viteConfigContent).toContain("sizes: '192x192'");
    expect(viteConfigContent).toContain("sizes: '512x512'");

    await build({ root: rootDir, logLevel: 'silent' });
    const manifestPath = path.join(rootDir, 'dist', 'manifest.webmanifest');
    expect(fs.existsSync(manifestPath)).toBe(true);

    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as {
      start_url?: string;
      scope?: string;
      display?: string;
      icons?: Array<{ sizes?: string }>;
    };
    expect(manifest.start_url).toBe('/ctrl-plus-plus/');
    expect(manifest.scope).toBe('/ctrl-plus-plus/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons?.map((i) => i.sizes)).toEqual(['192x192', '512x512']);
  });
});
