import { spawnSync } from 'node:child_process';
import { buildRelease } from './build.mjs';
import { analyzeLogs } from './check-logs.mjs';
import { deployRelease } from './deploy.mjs';

/**
 * Executes the full end-to-end deployment lifecycle:
 * 1) Unit & integration tests
 * 2) Reproducible build
 * 3) Staging deploy + verification + backup
 * 4) Production deploy + verification + backup
 * 5) Log & metric inspection
 * 6) Optional broken release simulation -> auto-rollback -> hotfix deploy
 */
async function main() {
  console.log('=== STAGE 1: Running unit & integration tests ===');
  const testRun = spawnSync(process.execPath, ['--test', 'tests/app.test.js'], {
    encoding: 'utf8',
    stdio: 'inherit',
  });
  if (testRun.status !== 0) {
    throw new Error('Test suite failed. Aborting pipeline.');
  }

  console.log('\n=== STAGE 2: Building release v1.0.0 ===');
  const build1 = buildRelease({ version: '1.0.0' });
  console.log(JSON.stringify(build1));

  console.log('\n=== STAGE 3: Deploying v1.0.0 to STAGING ===');
  const staging1 = await deployRelease({ env: 'staging', version: '1.0.0' });
  console.log(JSON.stringify(staging1, null, 2));

  console.log('\n=== STAGE 4: Promoting v1.0.0 to PRODUCTION ===');
  const prod1 = await deployRelease({ env: 'production', version: '1.0.0' });
  console.log(JSON.stringify(prod1, null, 2));

  console.log('\n=== STAGE 5: Inspecting Staging & Production Logs ===');
  console.log(JSON.stringify({ stagingLogs: analyzeLogs('staging'), prodLogs: analyzeLogs('production') }, null, 2));

  if (process.argv.includes('--simulate-incident')) {
    console.log('\n=== STAGE 6: Simulating broken release v1.1.0-bad in PRODUCTION ===');
    buildRelease({ version: '1.1.0-bad', simulateCrash: true });
    const badDeploy = await deployRelease({ env: 'production', version: '1.1.0-bad', autoRollback: true });
    console.log(JSON.stringify(badDeploy, null, 2));

    console.log('\n=== STAGE 7: Shipping verified hotfix v1.1.1 (Staging -> Production) ===');
    buildRelease({ version: '1.1.1', simulateCrash: false });
    const hotfixStaging = await deployRelease({ env: 'staging', version: '1.1.1' });
    const hotfixProd = await deployRelease({ env: 'production', version: '1.1.1' });
    console.log(JSON.stringify({ hotfixStaging, hotfixProd, postIncidentLogs: analyzeLogs('production') }, null, 2));
  }
}

main().catch((err) => {
  console.error('Pipeline failed:', err.message);
  process.exit(1);
});
