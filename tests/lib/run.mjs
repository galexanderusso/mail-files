// Runs suites one after the other and prints one line for each:  node tests/lib/run.mjs test1 test2 ...
// (1.5.2-rc.3, point 4) One suite has 30 minutes, not 15: suite 12 took 797 s in the check of rc.2.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const TESTS = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const results = path.join(process.env.TEST_BASE, 'results'); fs.mkdirSync(results, { recursive: true });
for (const name of process.argv.slice(2)) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(TESTS, `${name}.mjs`)], { env: process.env, encoding: 'utf8', maxBuffer: 1 << 26, timeout: 30 * 60_000 });
  const out = `${r.stdout || ''}${r.stderr ? `\n--- standard error ---\n${r.stderr}` : ''}`;
  fs.writeFileSync(path.join(results, `${name}.out`), out);
  const m = /: (\d+) passed, (\d+) failed\s*$/m.exec(r.stdout || '');
  console.log(`SUITE ${name}: ${m ? `${m[1]} passed, ${m[2]} failed` : 'NO RESULT LINE'}; ${r.signal ? `stopped by ${r.signal}` : `exit ${r.status}`}; ${Math.round((Date.now() - t0) / 1000)} s`);
}
