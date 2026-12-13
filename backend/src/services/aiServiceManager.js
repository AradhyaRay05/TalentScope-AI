/**
 * Supervises TalentScope's local Python FastAPI AI service (ai-service) when
 * launched via server.js so `npm start` in backend/ automatically boots and
 * binds http://127.0.0.1:8000 alongside the Node.js Express server.
 */

const fs = require('fs');
const path = require('path');
const { spawn, execFileSync, execSync } = require('child_process');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');
const AI_SERVICE_DIR = path.join(PROJECT_ROOT, 'ai-service');

let managedEnabled = false;
let childProc = null;
let startupPromise = null;
let exitHookRegistered = false;

const getBaseUrl = () =>
  (process.env.AI_SERVICE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');

const isLocalAiUrl = (urlStr) => {
  try {
    const u = new URL(urlStr);
    return u.hostname === '127.0.0.1' || u.hostname === 'localhost';
  } catch {
    return false;
  }
};

const getPortFromUrl = (urlStr) => {
  try {
    const u = new URL(urlStr);
    return u.port || (u.protocol === 'https:' ? '443' : '80');
  } catch {
    return '8000';
  }
};

const resolvePythonCommand = () => {
  const candidates = [];
  if (process.env.PYTHON_BIN) {
    candidates.push({ bin: process.env.PYTHON_BIN, preArgs: [] });
  }

  const venvPaths =
    process.platform === 'win32'
      ? [
          path.join(PROJECT_ROOT, '.venv', 'Scripts', 'python.exe'),
          path.join(AI_SERVICE_DIR, '.venv', 'Scripts', 'python.exe'),
          path.join(PROJECT_ROOT, 'venv', 'Scripts', 'python.exe'),
        ]
      : [
          path.join(PROJECT_ROOT, '.venv', 'bin', 'python'),
          path.join(AI_SERVICE_DIR, '.venv', 'bin', 'python'),
          path.join(PROJECT_ROOT, 'venv', 'bin', 'python'),
        ];

  for (const vp of venvPaths) {
    if (fs.existsSync(vp)) candidates.push({ bin: vp, preArgs: [] });
  }

  if (process.platform === 'win32') {
    candidates.push({ bin: 'python', preArgs: [] });
    candidates.push({ bin: 'py', preArgs: ['-3'] });
    candidates.push({ bin: 'python3', preArgs: [] });
  } else {
    candidates.push({ bin: 'python3', preArgs: [] });
    candidates.push({ bin: 'python', preArgs: [] });
  }

  for (const cand of candidates) {
    try {
      execFileSync(cand.bin, [...cand.preArgs, '-c', 'import fastapi, uvicorn'], {
        stdio: 'ignore',
        timeout: 5000,
      });
      return cand;
    } catch {
      continue;
    }
  }
  return null;
};

const pingHealth = async (baseUrl, timeoutMs = 2000) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}/health`, { signal: controller.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const spawnPythonUvicorn = (port) => {
  if (!fs.existsSync(path.join(AI_SERVICE_DIR, 'app.py'))) {
    console.warn(`[AI Service]: app.py not found at ${AI_SERVICE_DIR}`);
    return null;
  }

  const pyCmd = resolvePythonCommand();
  if (!pyCmd) {
    console.warn(
      '[AI Service]: Could not find a Python interpreter with fastapi and uvicorn installed. Install requirements.txt first.'
    );
    return null;
  }

  const args = [
    ...pyCmd.preArgs,
    '-m',
    'uvicorn',
    'app:app',
    '--host',
    '127.0.0.1',
    '--port',
    String(port),
  ];

  const proc = spawn(pyCmd.bin, args, {
    cwd: AI_SERVICE_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  proc.on('error', (err) => {
    console.warn(`[AI Service]: Failed to spawn uvicorn (${err.message})`);
    if (childProc === proc) childProc = null;
  });

  proc.stdout.on('data', (chunk) => {
    const line = chunk.toString().trim();
    if (line) console.log(`[AI Service]: ${line}`);
  });

  proc.stderr.on('data', (chunk) => {
    const line = chunk.toString().trim();
    if (line && /Uvicorn running|Application startup complete|ERROR|Traceback|ModuleNotFoundError/i.test(line)) {
      console.warn(`[AI Service]: ${line}`);
    }
  });

  proc.on('exit', (code) => {
    if (managedEnabled) {
      console.warn(`[AI Service]: Process exited with code ${code}`);
    }
    if (childProc === proc) {
      childProc = null;
    }
  });

  return proc;
};

const stopAiService = () => {
  managedEnabled = false;
  if (childProc && childProc.pid) {
    const pid = childProc.pid;
    childProc = null;
    try {
      if (process.platform === 'win32') {
        execSync(`taskkill /pid ${pid} /T /F`, { stdio: 'ignore' });
      } else {
        process.kill(pid, 'SIGTERM');
      }
    } catch {}
  }
};

const ensureAiServiceReady = async (maxWaitMs = 45000) => {
  if (!managedEnabled || process.env.AI_AUTO_START === 'false') {
    return false;
  }

  const baseUrl = getBaseUrl();
  if (!isLocalAiUrl(baseUrl)) {
    return false;
  }

  if (await pingHealth(baseUrl, 1500)) {
    return true;
  }

  if (startupPromise) {
    return await startupPromise;
  }

  startupPromise = (async () => {
    const port = getPortFromUrl(baseUrl);
    if (!childProc || childProc.killed) {
      console.log(`[AI Service]: Binding & starting FastAPI server at ${baseUrl}...`);
      childProc = spawnPythonUvicorn(port);
      if (!childProc) {
        return false;
      }
    }

    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      if (!childProc) {
        return await pingHealth(baseUrl, 1500);
      }
      if (await pingHealth(baseUrl, 2000)) {
        console.log(`[AI Service]: FastAPI 4-model AI server READY & BOUND at ${baseUrl}`);
        return true;
      }
      await sleep(700);
    }
    console.warn(`[AI Service]: Timed out waiting for FastAPI server at ${baseUrl}`);
    return false;
  })();

  try {
    return await startupPromise;
  } finally {
    startupPromise = null;
  }
};

const initAiServiceManager = () => {
  managedEnabled = true;
  if (!exitHookRegistered) {
    exitHookRegistered = true;
    process.once('exit', stopAiService);
  }
  if (process.env.AI_AUTO_START === 'false') return Promise.resolve(false);
  return ensureAiServiceReady();
};

const isManagedAiEnabled = () => managedEnabled;

module.exports = {
  initAiServiceManager,
  ensureAiServiceReady,
  stopAiService,
  isManagedAiEnabled,
};
