import fs from 'node:fs';
import path from 'node:path';
import { getEnvConfig, readState, verifyDeployedRelease } from './deploy.mjs';

const ROOT = process.cwd();

/**
 * Manually rolls back an environment to its previous known-good release.
 */
export async function rollbackRelease(targetEnv) {
  const envCfg = getEnvConfig(targetEnv);
  const state = readState(envCfg.stateFile);
  if (!state.previous) {
    throw new Error(`No previous release recorded for ${targetEnv} to roll back to.`);
  }

  const targetVersion = state.previous;
  const releaseDir = path.join(ROOT, 'releases', targetVersion);
  const manifest = JSON.parse(
    fs.readFileSync(path.join(releaseDir, 'release-manifest.json'), 'utf8')
  );

  const nextState = {
    current: targetVersion,
    previous: state.current,
    updatedAt: new Date().toISOString(),
    history: [
      ...state.history,
      {
        action: 'manual_rollback',
        from: state.current,
        to: targetVersion,
        timestamp: new Date().toISOString(),
      },
    ],
  };
  fs.writeFileSync(envCfg.stateFile, JSON.stringify(nextState, null, 2));

  const verification = await verifyDeployedRelease(
    targetEnv,
    releaseDir,
    targetVersion,
    Boolean(manifest.simulateCrash)
  );

  return {
    status: 'rolled_back',
    env: targetEnv,
    restoredVersion: targetVersion,
    revertedFrom: state.current,
    verification,
  };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const envIdx = process.argv.indexOf('--env');
  const targetEnv = envIdx !== -1 ? process.argv[envIdx + 1] : 'production';
  rollbackRelease(targetEnv)
    .then((res) => console.log(JSON.stringify(res, null, 2)))
    .catch((err) => {
      console.error('Rollback failed:', err.message);
      process.exit(1);
    });
}
