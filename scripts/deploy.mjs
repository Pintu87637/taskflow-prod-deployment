import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { backupDatabase } from './backup-db.mjs';

const ROOT = process.cwd();
const ENV_PORTS = { staging: 4001, production: 4000 };

export function getEnvConfig(targetEnv) {
  if (!ENV_PORTS[targetEnv]) {
    throw new Error(`Unsupported environment "${targetEnv}". Use staging or production.`);
  }
  const port = ENV_PORTS[targetEnv];
  const envDir = path.join(ROOT, 'deployments', targetEnv);
  return {
    APP_ENV: targetEnv,
    NODE_ENV: 'production',
    PORT: String(port),
    HOST: '127.0.0.1',
    BASE_DIR: ROOT,
    CORS_ORIGIN: `http://127.0.0.1:${port}`,
    DB_PATH: `deployments/${targetEnv}/data/${targetEnv}.db`,
    LOG_FILE: `deployments/${targetEnv}/logs/${targetEnv}.log`,
    BACKUP_DIR: `deployments/${targetEnv}/backups`,
    RATE_LIMIT_MAX: targetEnv === 'production' ? '200' : '120',
    envDir,
    stateFile: path.join(envDir, 'release-state.json'),
  };
}

export function readState(stateFile) {
  if (!fs.existsSync(stateFile)) {
    return { current: null, previous: null, history: [] };
  }
  return JSON.parse(fs.readFileSync(stateFile, 'utf8'));
}

function writeState(stateFile, state) {
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
}

async function waitForServer(url, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${url}/health`);
      if (res.status === 200 || res.status === 503) return res.status;
    } catch {
      // Server still starting.
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for server at ${url}`);
}

/**
 * Starts a deployed release, runs smoke tests, and stops the process cleanly.
 */
export async function verifyDeployedRelease(targetEnv, releaseDir, releaseVersion, simulateCrash) {
  const envCfg = getEnvConfig(targetEnv);
  const url = `http://${envCfg.HOST}:${envCfg.PORT}`;
  const childEnv = {
    ...process.env,
    ...envCfg,
    APP_VERSION: releaseVersion,
    SIMULATE_CRASH: simulateCrash ? 'true' : 'false',
  };

  const serverProc = spawn(process.execPath, [path.join(releaseDir, 'src', 'server.js')], {
    cwd: releaseDir,
    env: childEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForServer(url);
    const smoke = spawnSync(process.execPath, [path.join(releaseDir, 'tests', 'smoke.mjs')], {
      env: {
        ...process.env,
        SMOKE_URL: url,
        EXPECTED_ENV: targetEnv,
        EXPECTED_VERSION: releaseVersion,
      },
      encoding: 'utf8',
    });

    if (smoke.status !== 0) {
      throw new Error(smoke.stderr || smoke.stdout || 'Smoke test failed');
    }
    const metricsRes = await fetch(`${url}/metrics`);
    const metrics = await metricsRes.json();
    return { smoke: JSON.parse(smoke.stdout.trim()), metrics };
  } finally {
    serverProc.kill('SIGTERM');
    await new Promise((resolve) => serverProc.once('exit', resolve));
  }
}

/**
 * Deploys a built release to staging or production with pre-deploy DB backup and auto-rollback.
 */
export async function deployRelease({ env: targetEnv, version, autoRollback = true }) {
  const envCfg = getEnvConfig(targetEnv);
  const releaseDir = path.join(ROOT, 'releases', version);
  const manifestPath = path.join(releaseDir, 'release-manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Release "${version}" not found. Run build first.`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  // Take a pre-deploy snapshot if a database already exists.
  let preBackup = null;
  if (fs.existsSync(path.join(ROOT, envCfg.DB_PATH))) {
    preBackup = await backupDatabase(envCfg);
  }

  const prevState = readState(envCfg.stateFile);
  const nextState = {
    current: version,
    previous: prevState.current,
    updatedAt: new Date().toISOString(),
    history: [
      ...prevState.history,
      { action: 'deploy', version, timestamp: new Date().toISOString() },
    ],
  };
  writeState(envCfg.stateFile, nextState);

  try {
    const verification = await verifyDeployedRelease(
      targetEnv,
      releaseDir,
      version,
      Boolean(manifest.simulateCrash)
    );
    const postBackup = await backupDatabase(envCfg);
    return {
      status: 'deployed',
      env: targetEnv,
      version,
      previousVersion: prevState.current,
      preBackup,
      postBackup,
      verification,
    };
  } catch (err) {
    if (autoRollback && prevState.current) {
      const rollbackDir = path.join(ROOT, 'releases', prevState.current);
      const rollbackManifest = JSON.parse(
        fs.readFileSync(path.join(rollbackDir, 'release-manifest.json'), 'utf8')
      );
      writeState(envCfg.stateFile, {
        current: prevState.current,
        previous: version,
        updatedAt: new Date().toISOString(),
        history: [
          ...nextState.history,
          {
            action: 'auto_rollback',
            from: version,
            to: prevState.current,
            reason: err.message,
            timestamp: new Date().toISOString(),
          },
        ],
      });
      const recovered = await verifyDeployedRelease(
        targetEnv,
        rollbackDir,
        prevState.current,
        Boolean(rollbackManifest.simulateCrash)
      );
      return {
        status: 'rolled_back',
        env: targetEnv,
        failedVersion: version,
        restoredVersion: prevState.current,
        failureReason: err.message,
        recovered,
      };
    }
    throw err;
  }
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const envIdx = process.argv.indexOf('--env');
  const verIdx = process.argv.indexOf('--version');
  const targetEnv = envIdx !== -1 ? process.argv[envIdx + 1] : 'staging';
  const version = verIdx !== -1 ? process.argv[verIdx + 1] : '1.0.0';
  deployRelease({ env: targetEnv, version })
    .then((res) => console.log(JSON.stringify(res, null, 2)))
    .catch((err) => {
      console.error('Deployment error:', err.message);
      process.exit(1);
    });
}
