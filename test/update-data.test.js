import test from 'node:test';
import assert from 'node:assert/strict';
import { STEPS, VERIFY_STEPS } from '../tools/update-data.mjs';
import { bumpSemver, applyVersion, readCurrent, versionsOf } from '../tools/bump-version.mjs';

test('数据更新步骤顺序：fetch → derivatives → cmp → slim，且不漏 build-cmp-data', () => {
  assert.deepEqual(STEPS.map((s) => s.id), ['fetch', 'derivatives', 'cmp', 'slim']);
  const args = STEPS.map((s) => s.args[0]);
  assert.ok(args.includes('tools/build-cmp-data.mjs'), '必须包含 build-cmp-data.mjs（最常见的数据事故）');
  assert.ok(args.indexOf('tools/fetch-data.mjs') < args.indexOf('tools/build-derivatives.mjs'));
  assert.ok(args.indexOf('tools/build-derivatives.mjs') < args.indexOf('tools/build-cmp-data.mjs'));
});

test('数据更新门禁顺序：单测 → 静态 → 预算 → 体检，最后一项是体检', () => {
  assert.deepEqual(VERIFY_STEPS.map((s) => s.id), ['tests', 'static', 'budget', 'audit']);
  assert.ok(VERIFY_STEPS[0].args.includes('--test'));
  assert.ok(VERIFY_STEPS[0].args.some((a) => a.startsWith('test/') && a.endsWith('.test.js')));
});

test('bumpSemver：patch / minor / major', () => {
  assert.equal(bumpSemver('1.9.5', 'patch'), '1.9.6');
  assert.equal(bumpSemver('1.9.5', 'minor'), '1.10.0');
  assert.equal(bumpSemver('1.9.5', 'major'), '2.0.0');
  assert.throws(() => bumpSemver('1.9', 'patch'));
});

const sample = () => ({
  pkg: '{\n  "name": "dividend-tool",\n  "version": "1.9.5",\n  "private": true\n}\n',
  main: "const APP_VERSION = '1.9.5';\nconsole.log(APP_VERSION);\n",
  sw: "const SHELL_CACHE = 'hongli-shell-v1.9.5';\nconst DATA_CACHE = 'hongli-data-v3';\n",
});

test('applyVersion：三处同升，DATA_CACHE 原样不动', () => {
  const { out, from, to } = applyVersion(sample(), '1.10.0');
  assert.equal(from, '1.9.5');
  assert.equal(to, '1.10.0');
  assert.ok(out.pkg.includes('"version": "1.10.0"'));
  assert.ok(out.main.includes("const APP_VERSION = '1.10.0';"));
  assert.ok(out.sw.includes("const SHELL_CACHE = 'hongli-shell-v1.10.0';"));
  assert.ok(out.sw.includes("const DATA_CACHE = 'hongli-data-v3';"), 'DATA_CACHE 不能被版本升级改动');
  assert.deepEqual(Object.values(versionsOf(out)), ['1.10.0', '1.10.0', '1.10.0']);
});

test('applyVersion：三处原本不一致 / 命中 0 次都直接报错，不静默成功', () => {
  const bad = sample();
  bad.sw = bad.sw.replace('v1.9.5', 'v1.9.4');
  assert.throws(() => applyVersion(bad, '1.10.0'), /不一致/);
  const miss = sample();
  miss.main = "const OTHER = '1.9.5';\n";
  assert.throws(() => applyVersion(miss, '1.10.0'), /命中 0 次/);
  assert.throws(() => applyVersion(sample(), '1.10'), /X\.Y\.Z/);
});

test('仓库当前三处版本号一致（防止已漂移的基线被继续升版）', () => {
  const cur = versionsOf(readCurrent());
  assert.equal(new Set(Object.values(cur)).size, 1, JSON.stringify(cur));
});

test('W1 权重预设：按代码 6 只、合计 100（与页面 W1 按钮同源）', async () => {
  const { W1_WEIGHTS } = await import('../src/engine/plan.js');
  assert.deepEqual(Object.keys(W1_WEIGHTS).sort(), ['000333', '600036', '600066', '600887', '601318', '601398']);
  assert.equal(Object.values(W1_WEIGHTS).reduce((a, b) => a + b, 0), 100);
});
