#!/usr/bin/env node
/**
 * 数据更新一条命令：把交接文档 §4.2 的手工步骤固化成固定顺序，避免漏跑 build-cmp-data。
 *
 * 用法：
 *   node tools/update-data.mjs              # 抓数 + 重建派生 + 门禁
 *   node tools/update-data.mjs --skip-fetch # 只重建派生 + 门禁（接口挂了/离线重算）
 *   node tools/update-data.mjs --push       # 门禁通过且 data/ 有变化时自动 commit + push
 *   node tools/update-data.mjs --skip-fetch --push
 *
 * 顺序（不能乱）：
 *   1. fetch-data.mjs all        quotes + monthly + index
 *   2. build-derivatives.mjs     dy-pct（依赖新 quotes + monthly）
 *   3. build-cmp-data.mjs        月线分片 + cmp-yearly + cmp-fin（依赖新 monthly + finance-history）
 *   4. build-slim-data.mjs       finance-core / finance-extra（幂等；依赖 finance-current）
 *   5. 门禁                      单测 → check-static → check-budget → audit-app
 *
 * 任何一步非零退出立即停下并打印步骤名；不会带着坏数据继续往下跑。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NODE = process.execPath;

/** 固定步骤表：测试会钉住顺序（fetch → derivatives → cmp-data → slim → verify） */
export const STEPS = [
  { id: 'fetch', name: '抓行情 / 月线 / 指数', args: ['tools/fetch-data.mjs', 'all'], skipFlag: '--skip-fetch' },
  { id: 'derivatives', name: '重建股息率分位 dy-pct.json', args: ['tools/build-derivatives.mjs'] },
  { id: 'cmp', name: '重建月线分片 + 组合对比数据', args: ['tools/build-cmp-data.mjs'] },
  { id: 'slim', name: '重算财务拆分 finance-core / finance-extra', args: ['tools/build-slim-data.mjs'] },
];

const testFiles = () => {
  const dir = path.join(ROOT, 'test');
  return fs.readdirSync(dir).filter((f) => f.endsWith('.test.js')).sort().map((f) => path.join('test', f));
};

/** 门禁：与 npm run verify 完全等价（单测 → 静态 → 预算 → 体检） */
export const VERIFY_STEPS = [
  { id: 'tests', name: '单测', args: ['--test', ...testFiles()] },
  { id: 'static', name: '静态检查', args: ['tools/check-static.mjs'] },
  { id: 'budget', name: '首屏性能预算', args: ['tools/check-budget.mjs'] },
  { id: 'audit', name: '数据体检', args: ['tools/audit-app.mjs'] },
];

function localDate() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function runStep(step, extra = []) {
  const started = Date.now();
  console.log(`\n[update:data] ${step.name} …`);
  const r = spawnSync(NODE, extra.concat(step.args), { cwd: ROOT, stdio: 'inherit' });
  const sec = ((Date.now() - started) / 1000).toFixed(1);
  if (r.status !== 0) {
    console.error(`\n[update:data] ✗ 失败：${step.name}（exit ${r.status}，${sec}s）——已停在当前步骤`);
    process.exit(r.status || 1);
  }
  console.log(`[update:data] ✓ ${step.name}（${sec}s）`);
}

function runCmd(cmd, args, label) {
  const r = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`[update:data] ✗ ${label} 失败（exit ${r.status}）`);
    process.exit(r.status || 1);
  }
}

export function main(argv = process.argv.slice(2)) {
  const flags = new Set(argv);
  const skipFetch = flags.has('--skip-fetch');
  const push = flags.has('--push');

  for (const step of STEPS) {
    if (step.skipFlag && flags.has(step.skipFlag)) { console.log(`[update:data] 跳过：${step.name}`); continue; }
    runStep(step);
  }
  for (const step of VERIFY_STEPS) runStep(step);

  // 数据有没有变化（只看 data/，其它未提交改动不跟着自动推）
  const st = spawnSync('git', ['status', '--porcelain', '--', 'data'], { cwd: ROOT, encoding: 'utf8' });
  const dirty = (st.stdout || '').split('\n').filter(Boolean);
  if (!dirty.length) {
    console.log('\n[update:data] data/ 无变化，不需要提交。');
    return;
  }
  console.log(`\n[update:data] data/ 有 ${dirty.length} 个文件变化。`);
  if (!push) {
    console.log('[update:data] 未带 --push：没有提交。确认无误后手动：');
    console.log(`  git add data && git commit -m "数据更新 ${localDate()}：行情/月线/派生数据刷新" && git push origin main`);
    return;
  }
  runCmd('git', ['add', 'data'], 'git add data');
  runCmd('git', ['commit', '-m', `数据更新 ${localDate()}：行情/月线/派生数据刷新`], 'git commit');
  runCmd('git', ['push', 'origin', 'main'], 'git push origin main');
  console.log('\n[update:data] 已推送。等 1–2 分钟让 Pages 重建，再刷新线上确认 quotes.json 日期。');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
