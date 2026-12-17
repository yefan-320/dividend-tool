#!/usr/bin/env node
/**
 * 版本号三处一起升：漏一处 = 老用户永远看旧页面（交接文档 §3.2）。
 *
 * 用法：
 *   node tools/bump-version.mjs 1.9.6      # 指定版本
 *   node tools/bump-version.mjs patch      # 1.9.5 → 1.9.6
 *   node tools/bump-version.mjs minor      # 1.9.5 → 1.10.0
 *   node tools/bump-version.mjs major      # 1.9.5 → 2.0.0
 *   node tools/bump-version.mjs --check    # 只检查三处是否一致（CI/门禁可用）
 *
 * 只改这三处，绝不动 DATA_CACHE（hongli-data-vN）：数据格式没变就不该清用户数据：
 *   package.json                  "version"
 *   src/main.js                   APP_VERSION
 *   sw.js                         SHELL_CACHE = 'hongli-shell-vX.Y.Z'
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

export function bumpSemver(cur, kind) {
  const m = SEMVER.exec(String(cur || '').trim());
  if (!m) throw new Error(`当前版本号不是 X.Y.Z：${cur}`);
  const [maj, min, pat] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (kind === 'major') return `${maj + 1}.0.0`;
  if (kind === 'minor') return `${maj}.${min + 1}.0`;
  if (kind === 'patch') return `${maj}.${min}.${pat + 1}`;
  throw new Error(`未知的版本类型：${kind}（可选 major / minor / patch 或直接给 X.Y.Z）`);
}

/** 纯文本变换：每处必须恰好命中一次，否则抛错（避免正则没匹配却宣布成功） */
export function applyVersion(texts, version) {
  if (!SEMVER.test(version)) throw new Error(`版本号格式必须是 X.Y.Z：${version}`);
  const rules = [
    ['package.json', texts.pkg, /("version"\s*:\s*")(\d+\.\d+\.\d+)(")/g],
    ['src/main.js', texts.main, /(const APP_VERSION = ')(\d+\.\d+\.\d+)(';)/g],
    ['sw.js', texts.sw, /(const SHELL_CACHE = 'hongli-shell-v)(\d+\.\d+\.\d+)(';)/g],
  ];
  const out = { ...texts };
  const found = {};
  for (const [file, src, re] of rules) {
    if (typeof src !== 'string') throw new Error(`缺少 ${file} 内容`);
    const hits = [...src.matchAll(re)];
    if (hits.length !== 1) throw new Error(`${file} 里版本号模式命中 ${hits.length} 次（应为 1 次）`);
    found[file] = hits[0][2];
    out[file === 'package.json' ? 'pkg' : file === 'src/main.js' ? 'main' : 'sw'] = src.replace(re, `$1${version}$3`);
  }
  // 三处原本必须一致，避免在已经漂移的基线上继续盲改
  const uniq = [...new Set(Object.values(found))];
  if (uniq.length !== 1) throw new Error(`三处版本号已经不一致：${JSON.stringify(found)}，请先修齐再升`);
  return { out, from: uniq[0], to: version };
}

export function readCurrent() {
  const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
  return { pkg: read('package.json'), main: read('src/main.js'), sw: read('sw.js') };
}

export function versionsOf(texts) {
  const pick = (src, re) => (re.exec(src) || [])[1] || null;
  return {
    'package.json': pick(texts.pkg, /"version"\s*:\s*"(\d+\.\d+\.\d+)"/),
    'src/main.js': pick(texts.main, /const APP_VERSION = '(\d+\.\d+\.\d+)';/),
    'sw.js': pick(texts.sw, /const SHELL_CACHE = 'hongli-shell-v(\d+\.\d+\.\d+)';/),
  };
}

function main(argv) {
  const texts = readCurrent();
  const cur = versionsOf(texts);
  const uniq = [...new Set(Object.values(cur))];
  if (uniq.length !== 1 || !uniq[0]) {
    console.error('✗ 三处版本号不一致：', cur);
    process.exit(1);
  }
  if (argv.includes('--check') || !argv.length) {
    console.log(`✓ 三处版本号一致：v${uniq[0]}（package.json / main.js APP_VERSION / sw.js SHELL_CACHE）`);
    return;
  }
  const arg = argv[0];
  const version = SEMVER.test(arg) ? arg : bumpSemver(uniq[0], arg);
  const sameOrOlder = SEMVER.exec(version) && SEMVER.exec(uniq[0]);
  if (sameOrOlder) {
    const cmp = (a, b) => (a[1] - b[1]) || (a[2] - b[2]) || (a[3] - b[3]);
    if (cmp(SEMVER.exec(version), SEMVER.exec(uniq[0])) <= 0) throw new Error(`新版本 ${version} 必须大于当前 ${uniq[0]}（用户靠升号拿新版）`);
  }
  const { out } = applyVersion(texts, version);
  fs.writeFileSync(path.join(ROOT, 'package.json'), out.pkg);
  fs.writeFileSync(path.join(ROOT, 'src/main.js'), out.main);
  fs.writeFileSync(path.join(ROOT, 'sw.js'), out.sw);
  console.log(`✓ 版本号 v${uniq[0]} → v${version}（package.json / main.js APP_VERSION / sw.js SHELL_CACHE）`);
  console.log('  下一步：node tools/check-static.mjs && npm run verify，并同步 README 的版本号');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try { main(process.argv.slice(2)); } catch (e) { console.error('✗ ' + e.message); process.exit(1); }
}
