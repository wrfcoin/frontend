import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('../../', import.meta.url));
const modules = realpathSync(join(project, 'node_modules'));

for (const parent of ['worktrees', '.claude', '.claude/worktrees']) {
  test(`Jest discovers this checkout under ${parent} but skips nested checkouts`, t => {
    const base = mkdtempSync(join(tmpdir(), 'jest-discovery-'));
    t.after(() => rmSync(base, { recursive: true, force: true }));
    const root = join(realpathSync(base), parent, 'frontend');
    mkdirSync(join(root, 'jest'), { recursive: true });
    symlinkSync(modules, join(root, 'node_modules'), 'junction');
    for (const file of ['jest.config.cjs', 'jest.setup.cjs', 'jest/viteImportMetaEnvTransformer.cjs']) {
      copyFileSync(join(project, file), join(root, file));
    }
    const wanted = ['src/current.test.js', 'src/__tests__/current.tsx', 'worktrees-old/ok.spec.ts', 'xclaude/ok.test.js'];
    const ignored = [
      'worktrees/sibling/child.test.js', '.claude/worktrees/other/child.test.js',
      'pkg/worktrees/other/child.test.js', 'pkg/.claude/child.test.js',
      'backups/old.test.js', 'src/__tests__/playwright/browser.spec.js',
    ];
    for (const file of [...wanted, ...ignored]) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), "test('fixture', () => {});\n");
    }
    const output = execFileSync(process.execPath, [
      join(modules, 'jest/bin/jest.js'), '--listTests', '--json', '--runInBand', '--no-cache',
    ], { cwd: root, encoding: 'utf8', timeout: 20_000 });
    assert.deepEqual(JSON.parse(output).sort(), wanted.map(file => join(root, file)).sort());
  });
}
