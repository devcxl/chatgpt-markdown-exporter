import { describe, it, expect, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/* scripts/verify-artifact-i18n.mjs 是发布流程的产物级回归防线（issue #11）：
 * 源码层面的 manifest-i18n.test.ts 看不到构建后 _locales 是否真的存在。 */

const script = resolve(process.cwd(), 'scripts/verify-artifact-i18n.mjs');
const tempDirs: string[] = [];

function makeArtifact(options: {
  manifest?: Record<string, unknown>;
  locales?: Record<string, Record<string, { message: string }>>;
} = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'artifact-i18n-'));
  tempDirs.push(dir);

  const manifest = options.manifest ?? {
    manifest_version: 3,
    name: '__MSG_extName__',
    description: '__MSG_extDescription__',
    default_locale: 'en',
    action: { default_title: '__MSG_extDefaultTitle__' },
  };
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));

  const locales = options.locales ?? {
    en: {
      extName: { message: 'Exporter' },
      extDescription: { message: 'Export chats' },
      extDefaultTitle: { message: 'Exporter' },
    },
    zh_CN: {
      extName: { message: '导出器' },
      extDescription: { message: '导出对话' },
      extDefaultTitle: { message: '导出器' },
    },
  };

  for (const [locale, messages] of Object.entries(locales)) {
    mkdirSync(join(dir, '_locales', locale), { recursive: true });
    writeFileSync(join(dir, '_locales', locale, 'messages.json'), JSON.stringify(messages));
  }

  return dir;
}

function run(dir: string): { ok: boolean; output: string } {
  try {
    const stdout = execFileSync(process.execPath, [script, dir], { encoding: 'utf-8' });
    return { ok: true, output: stdout };
  }
  catch (error) {
    const failed = error as { stdout?: string; stderr?: string };
    return { ok: false, output: `${failed.stdout ?? ''}${failed.stderr ?? ''}` };
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe('verify-artifact-i18n', () => {
  it('_locales 与 manifest 占位符齐全时通过', () => {
    const result = run(makeArtifact());

    expect(result.ok).toBe(true);
    expect(result.output).toContain('校验通过');
  });

  it('产物缺少 _locales 时失败', () => {
    const dir = makeArtifact({ locales: {} });
    const result = run(dir);

    expect(result.ok).toBe(false);
    expect(result.output).toContain('_locales/en/messages.json');
    expect(result.output).toContain('_locales/zh_CN/messages.json');
  });

  it('manifest 占位符在某个 locale 中缺文案时失败', () => {
    const dir = makeArtifact({
      locales: {
        en: {
          extName: { message: 'Exporter' },
          extDescription: { message: 'Export chats' },
          extDefaultTitle: { message: 'Exporter' },
        },
        zh_CN: {
          extName: { message: '导出器' },
          extDescription: { message: '导出对话' },
        },
      },
    });
    const result = run(dir);

    expect(result.ok).toBe(false);
    expect(result.output).toContain('zh_CN');
    expect(result.output).toContain('extDefaultTitle');
  });

  it('manifest 名称硬编码而非 __MSG_ 时失败', () => {
    const dir = makeArtifact({
      manifest: {
        manifest_version: 3,
        name: 'ChatGPT Markdown Exporter',
        description: '__MSG_extDescription__',
        default_locale: 'en',
        action: { default_title: '__MSG_extDefaultTitle__' },
      },
    });
    const result = run(dir);

    expect(result.ok).toBe(false);
    expect(result.output).toContain('manifest.name');
  });

  it('缺少 default_locale 时失败', () => {
    const dir = makeArtifact({
      manifest: {
        manifest_version: 3,
        name: '__MSG_extName__',
        description: '__MSG_extDescription__',
        action: { default_title: '__MSG_extDefaultTitle__' },
      },
    });
    const result = run(dir);

    expect(result.ok).toBe(false);
    expect(result.output).toContain('default_locale');
  });
});
