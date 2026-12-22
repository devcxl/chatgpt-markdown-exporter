/**
 * 校验构建产物的本地化链路（issue #11 的回归防线）。
 *
 * 单元测试只能读源码配置；这里直接检查 dist 下的解包产物：
 *   - 每个源码 locale 都有对应的 _locales/<locale>/messages.json 且非空
 *   - manifest 声明了 default_locale
 *   - manifest 的 name / description / action.default_title 使用 __MSG_ 占位符
 *   - manifest 中所有 __MSG_ 引用在每种 locale 的 messages.json 里都能解析
 *
 * 用法：
 *   node scripts/verify-artifact-i18n.mjs [产物目录...]
 * 不传目录时默认检查 dist/chrome-mv3 与 dist/firefox-mv3。
 */
import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MSG_REF = /__MSG_([A-Za-z0-9_]+)__/g;
const MSG_ONLY = /^__MSG_[A-Za-z0-9_]+__$/;

function collectMsgRefs(value, refs = new Set()) {
  if (typeof value === 'string') {
    for (const match of value.matchAll(MSG_REF)) {
      refs.add(match[1]);
    }
  }
  else if (Array.isArray(value)) {
    for (const item of value) {
      collectMsgRefs(item, refs);
    }
  }
  else if (value && typeof value === 'object') {
    for (const item of Object.values(value)) {
      collectMsgRefs(item, refs);
    }
  }

  return refs;
}

async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf-8'));
}

async function expectedLocalesFromSource() {
  const localesDir = resolve(rootDir, 'src/locales');
  const files = await readdir(localesDir);

  return files
    .filter(name => name.endsWith('.json'))
    .map(name => name.replace(/\.json$/, ''))
    .sort();
}

/** 返回错误列表；空数组表示通过 */
export async function verifyArtifactI18n(artifactDir, expectedLocales) {
  const errors = [];
  const manifestPath = resolve(artifactDir, 'manifest.json');

  if (!existsSync(manifestPath)) {
    return [`缺少 manifest.json：${manifestPath}`];
  }

  let manifest;
  try {
    manifest = await readJson(manifestPath);
  }
  catch (error) {
    return [`manifest.json 无法解析：${error instanceof Error ? error.message : String(error)}`];
  }

  const defaultLocale = manifest.default_locale;

  if (typeof defaultLocale !== 'string' || !defaultLocale) {
    errors.push('manifest 缺少 default_locale（产物含 _locales 时浏览器会判为无效扩展）');
  }
  else if (!expectedLocales.includes(defaultLocale)) {
    errors.push(`default_locale=${defaultLocale} 没有对应的源码 locale`);
  }

  for (const [label, value] of [
    ['name', manifest.name],
    ['description', manifest.description],
    ['action.default_title', manifest.action?.default_title],
  ]) {
    if (label === 'action.default_title' && manifest.action === undefined) {
      continue;
    }

    if (typeof value !== 'string' || !MSG_ONLY.test(value)) {
      errors.push(`manifest.${label} 必须是 __MSG_ 占位符，实际为 ${JSON.stringify(value)}`);
    }
  }

  const refs = [...collectMsgRefs(manifest)].sort();

  if (refs.length === 0) {
    errors.push('manifest 中没有任何 __MSG_ 占位符（本地化已被绕过）');
  }

  for (const locale of expectedLocales) {
    const messagesPath = resolve(artifactDir, '_locales', locale, 'messages.json');

    if (!existsSync(messagesPath)) {
      errors.push(`缺少 _locales/${locale}/messages.json`);
      continue;
    }

    let messages;
    try {
      messages = await readJson(messagesPath);
    }
    catch (error) {
      errors.push(`_locales/${locale}/messages.json 无法解析：${error instanceof Error ? error.message : String(error)}`);
      continue;
    }

    if (!messages || typeof messages !== 'object' || Object.keys(messages).length === 0) {
      errors.push(`_locales/${locale}/messages.json 为空`);
      continue;
    }

    for (const key of refs) {
      const message = messages[key]?.message;

      if (typeof message !== 'string' || message.trim() === '') {
        errors.push(`_locales/${locale}/messages.json 缺少占位符 ${key} 对应的文案`);
      }
    }
  }

  return errors;
}

async function main() {
  const args = process.argv.slice(2);
  const artifactDirs = args.length > 0
    ? args.map(arg => resolve(process.cwd(), arg))
    : [
        resolve(rootDir, 'dist/chrome-mv3'),
        resolve(rootDir, 'dist/firefox-mv3'),
      ];
  const expectedLocales = await expectedLocalesFromSource();
  let failed = false;

  for (const dir of artifactDirs) {
    const errors = await verifyArtifactI18n(dir, expectedLocales);

    if (errors.length > 0) {
      failed = true;
      console.error(`产物本地化校验失败：${dir}`);

      for (const error of errors) {
        console.error(`  - ${error}`);
      }
    }
    else {
      console.log(`产物本地化校验通过：${dir}（${expectedLocales.join(', ')}）`);
    }
  }

  if (failed) {
    process.exit(1);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
