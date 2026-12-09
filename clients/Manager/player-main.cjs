const {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  nativeImage,
  safeStorage,
  screen,
  shell,
} = require('electron');
const http = require('http');
const https = require('https');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const {
  appendLogOutputTail,
  formatLogLine,
  formatLogMessage,
  formatProcessExitDetails,
  parseLogLine,
} = require('./logging.cjs');
const { escapeHtml, installNavigationGuards } = require('./navigation-security.cjs');
const { resolvePlayerRequestOrigin } = require('./player-origin.cjs');
const {
  getPlayerWindowOptions,
  startPlayerWindow,
} = require('./player-window-startup.cjs');
const { playerShortcuts, playerShortcutHelpText } = require('./player-shortcuts.cjs');

const projectRoot = path.resolve(__dirname, '../..');
const appIconSvgPath = path.join(projectRoot, 'public', 'branding', 'kiosk-icon.svg');
const appIconIcoPath = path.join(projectRoot, 'public', 'branding', 'kiosk-icon.ico');
const appIconIcnsPath = path.join(projectRoot, 'public', 'branding', 'dk-player.icns');

let playerWindow = null;
let playerServer = null;
let playerBackend = null;
let playerBackendConfig = null;
let playerBackendPort = null;
let playerBackendStarting = null;
const intentionallyStoppedBackends = new WeakSet();

function getPlayerLogPath() {
  return path.join(app.getPath('userData'), 'player-runtime.log');
}

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function writePlayerLog(level, message, source = 'player.lifecycle') {
  const record = { timestamp: Date.now(), level, source, message };
  const line = formatLogLine(record, Boolean(process.stdout.isTTY));
  process.stdout.write(`${line}\n`);
  try {
    const logPath = getPlayerLogPath();
    ensureDir(path.dirname(logPath));
    if (fs.existsSync(logPath) && fs.statSync(logPath).size >= 5 * 1024 * 1024) {
      const rotatedPath = `${logPath}.1`;
      if (fs.existsSync(rotatedPath)) fs.rmSync(rotatedPath);
      fs.renameSync(logPath, rotatedPath);
    }
    fs.appendFileSync(logPath, `${line}\n`, { encoding: 'utf-8', mode: 0o600 });
    fs.chmodSync(logPath, 0o600);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${formatLogLine({
      timestamp: Date.now(),
      level: 'error',
      source: 'player.logging',
      message: `Impossible d’écrire le journal du Player: ${detail}`,
    })}\n`);
  }
}

function registerPlayerShortcut(accelerator, callback) {
  try {
    if (globalShortcut.register(accelerator, callback)) return;
    writePlayerLog('warning', `Raccourci indisponible: ${accelerator}.`, 'player.shortcuts');
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    writePlayerLog(
      'warning',
      `Impossible d’enregistrer le raccourci ${accelerator}: ${detail}`,
      'player.shortcuts',
    );
  }
}

function writeBackendLog(line, fallbackLevel) {
  if (!line) return;
  const record = parseLogLine(line, fallbackLevel, 'player.backend');
  writePlayerLog(record.level, formatLogMessage(record), record.source);
}

function sanitizeInstanceId(instanceId) {
  return String(instanceId || 'default').replace(/[^a-z0-9_-]/gi, '_').slice(0, 80) || 'default';
}

function getPlayerStateDir() {
  return path.join(app.getPath('userData'), 'players');
}

function getPlayerStatePath(instanceId) {
  return path.join(getPlayerStateDir(), `${sanitizeInstanceId(instanceId)}.json`);
}

function loadAppIcon() {
  const preferredPaths = process.platform === 'win32'
    ? [appIconIcoPath, appIconSvgPath, appIconIcnsPath]
    : [appIconIcnsPath, appIconSvgPath, appIconIcoPath];

  for (const candidatePath of preferredPaths) {
    const iconFromFile = nativeImage.createFromPath(candidatePath);
    if (!iconFromFile.isEmpty()) {
      return iconFromFile;
    }
  }

  return nativeImage.createFromDataURL('data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="%23020617"/><rect x="14" y="16" width="36" height="26" rx="5" fill="%230ea5e9"/><circle cx="32" cy="48" r="5" fill="%23f97316"/></svg>');
}

function getConfigPath() {
  return path.join(app.getPath('userData'), 'player-config.json');
}

function getCurrentAutoStartSetting() {
  try {
    if (process.platform === 'win32' || process.platform === 'darwin') {
      return Boolean(app.getLoginItemSettings().openAtLogin);
    }
  } catch {
    return false;
  }
  return false;
}

function normalizeConfig(input) {
  const source = input && typeof input === 'object' ? input : {};
  const parsedUrl = String(source.playerUrl || '').trim();
  const sanitizedInstanceId = String(source.instanceId || '').trim() || 'windows-player';
  const configuredPort = Number(source.localServerPort);
  return {
    playerUrl: parsedUrl || process.env.DIGITAL_KIOSK_API_URL || 'http://127.0.0.1:4173',
    instanceId: sanitizeInstanceId(sanitizedInstanceId),
    localServerPort: Number.isInteger(configuredPort) && configuredPort >= 1024 && configuredPort <= 65535
      ? configuredPort
      : 4175,
    launchFullscreen: source.launchFullscreen !== false,
    autoStartOnLogin: Boolean(source.autoStartOnLogin)
  };
}

function configuredApiBase(config) {
  const fallback = 'http://127.0.0.1:4173';
  const rawUrl = String(config?.playerUrl || '').trim() || fallback;
  const parsed = new URL(rawUrl);
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new Error('L’URL de l’API doit être une URL HTTP(S) sans identifiants intégrés.');
  }
  return parsed.origin;
}

async function stopPlayerBackend() {
  const backend = playerBackend;
  playerBackend = null;
  playerBackendConfig = null;
  playerBackendPort = null;
  playerBackendStarting = null;
  if (!backend) return;
  intentionallyStoppedBackends.add(backend);
  if (backend.exitCode !== null) return;
  await new Promise((resolve) => {
    backend.once('close', resolve);
    backend.kill('SIGTERM');
  });
}

async function startPlayerBackend(apiBase, instanceId, allowedOrigins) {
  const configKey = `${apiBase}:${sanitizeInstanceId(instanceId)}:${allowedOrigins}`;
  if (playerBackend && playerBackend.exitCode === null && playerBackendConfig === configKey) {
    if (playerBackendStarting) return playerBackendStarting;
    return playerBackendPort;
  }
  await stopPlayerBackend();

  const backendPath = app.isPackaged
    ? path.join(process.resourcesPath, 'app.asar.unpacked', 'clients', 'player', 'server', 'player-backend.mjs')
    : path.join(projectRoot, 'clients', 'player', 'server', 'player-backend.mjs');
  const backendCwd = app.isPackaged ? process.resourcesPath : projectRoot;
  const backendDataDir = path.join(getPlayerStateDir(), `backend-${sanitizeInstanceId(instanceId)}`);
  const playerDistDir = path.join(projectRoot, 'clients', 'player', 'dist');
  const backend = spawn(process.execPath, [backendPath], {
    cwd: backendCwd,
    env: {
      ...process.env,
      DIGITAL_KIOSK_SERVER_URL: apiBase,
      ELECTRON_RUN_AS_NODE: '1',
      PLAYER_BACKEND_HOST: '127.0.0.1',
      PLAYER_BACKEND_PORT: '0',
      PLAYER_DISPLAY_PORT: '0',
      PLAYER_BACKEND_ALLOWED_ORIGINS: allowedOrigins,
      PLAYER_DIST_DIR: playerDistDir,
      PLAYER_DATA_DIR: backendDataDir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  playerBackend = backend;
  playerBackendConfig = configKey;
  const startedAt = Date.now();
  writePlayerLog(
    'info',
    `Démarrage du Backend Lecteur (exécutable=${process.execPath}; script=${backendPath}; répertoire=${backendCwd}; données=${backendDataDir}; ressources=${playerDistDir}; plateforme=${process.platform}/${process.arch}).`,
    'player.backend',
  );

  playerBackendStarting = new Promise((resolve, reject) => {
    let pending = '';
    let pendingError = '';
    let stdoutTail = '';
    let stderrTail = '';
    let settled = false;
    let readyState = false;
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(
        `Délai dépassé au démarrage du Backend Lecteur (${formatProcessExitDetails({
          code: backend.exitCode,
          signal: backend.signalCode,
          stdout: stdoutTail,
          stderr: stderrTail,
        })}).`,
      ));
      backend.kill('SIGTERM');
    }, 10000);

    const ready = (port) => {
      if (settled) return;
      settled = true;
      readyState = true;
      clearTimeout(timeout);
      playerBackendPort = port;
      writePlayerLog(
        'info',
        `Backend Lecteur prêt (port=${port}; durée=${Date.now() - startedAt} ms).`,
        'player.backend',
      );
      resolve(port);
    };

    backend.stdout.on('data', (chunk) => {
      const output = chunk.toString();
      stdoutTail = appendLogOutputTail(stdoutTail, output);
      pending += output;
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() || '';
      for (const line of lines) {
        const match = line.match(/^PLAYER_BACKEND_READY:(\d+)$/);
        if (match) {
          ready(Number(match[1]));
        } else if (line !== 'Backend Lecteur prêt.') {
          writeBackendLog(line, 'info');
        }
      }
    });
    backend.stderr.on('data', (chunk) => {
      const output = chunk.toString();
      stderrTail = appendLogOutputTail(stderrTail, output);
      pendingError += output;
      const lines = pendingError.split(/\r?\n/);
      pendingError = lines.pop() || '';
      for (const line of lines) writeBackendLog(line, 'error');
    });
    backend.once('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      const detailedError = new Error(
        `Impossible de lancer le Backend Lecteur (exécutable=${process.execPath}; script=${backendPath}; répertoire=${backendCwd}): ${error.message}`,
        { cause: error },
      );
      writePlayerLog('error', detailedError.message, 'player.backend');
      reject(detailedError);
    });
    backend.once('close', (code, signal) => {
      if (pending) writeBackendLog(pending, 'info');
      if (pendingError) writeBackendLog(pendingError, 'error');
      const exitDetails = formatProcessExitDetails({
        code,
        signal,
        stdout: stdoutTail,
        stderr: stderrTail,
      });
      if (playerBackend === backend) {
        playerBackend = null;
        playerBackendConfig = null;
        playerBackendPort = null;
        playerBackendStarting = null;
      }
      if (readyState && intentionallyStoppedBackends.has(backend)) return;
      if (readyState) {
        writePlayerLog(
          'error',
          `Le Backend Lecteur s’est arrêté après son démarrage (${exitDetails}; durée=${Date.now() - startedAt} ms).`,
          'player.backend',
        );
        return;
      }
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeout);
      const error = new Error(
        `Le Backend Lecteur s’est arrêté au démarrage (${exitDetails}; durée=${Date.now() - startedAt} ms).`,
      );
      writePlayerLog('error', error.message, 'player.backend');
      reject(error);
    });
  });

  try {
    const readyPort = await playerBackendStarting;
    return readyPort;
  } catch (error) {
    if (playerBackend === backend) {
      playerBackend = null;
      playerBackendConfig = null;
      playerBackendStarting = null;
    }
    if (!(error instanceof Error)) {
      writePlayerLog('error', 'Erreur inconnue au démarrage du Backend Lecteur.', 'player.backend');
    }
    throw error;
  }
}

async function startPackagedPlayerServer(apiBase, instanceId, port) {
  const builtPagePath = path.join(projectRoot, 'clients', 'player', 'dist', 'index.html');
  const staticRoot = path.dirname(builtPagePath);
  const allowedOrigins = new Set();
  let backendPort;
  const mimeTypes = {
    '.css': 'text/css; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.ico': 'image/x-icon',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.js': 'text/javascript; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.woff2': 'font/woff2',
  };

  const localServer = http.createServer((request, response) => {
    const requestUrl = new URL(request.url || '/', 'http://127.0.0.1');
    if (requestUrl.pathname === '/player-api' || requestUrl.pathname.startsWith('/player-api/')) {
      const target = new URL(`${requestUrl.pathname}${requestUrl.search}`, `http://127.0.0.1:${backendPort}`);
      const requestOrigin = resolvePlayerRequestOrigin(request.headers, allowedOrigins);
      const headers = {
        ...request.headers,
        host: target.host,
      };
      if (requestOrigin) headers.origin = requestOrigin;
      const upstream = http.request(target, {
        method: request.method,
        headers,
      }, (upstreamResponse) => {
        response.writeHead(upstreamResponse.statusCode || 502, upstreamResponse.headers);
        upstreamResponse.pipe(response);
      });
      upstream.on('error', (error) => {
        if (response.headersSent) {
          response.destroy(error);
          return;
        }
        response.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
        response.end(JSON.stringify({ error: { code: 'PLAYER_BACKEND_UNAVAILABLE', message: 'Le Backend Lecteur local est indisponible.' } }));
      });
      request.pipe(upstream);
      return;
    }
    if (requestUrl.pathname === '/api' || requestUrl.pathname.startsWith('/api/')) {
      const target = new URL(`${requestUrl.pathname}${requestUrl.search}`, apiBase);
      const transport = target.protocol === 'https:' ? https : http;
      const upstream = transport.request(target, {
        method: request.method,
        headers: {
          ...request.headers,
          host: target.host,
          origin: apiBase,
        },
      }, (upstreamResponse) => {
        response.writeHead(upstreamResponse.statusCode || 502, upstreamResponse.headers);
        upstreamResponse.pipe(response);
      });
      upstream.on('error', (error) => {
        if (response.headersSent) {
          response.destroy(error);
          return;
        }
        response.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
        response.end(JSON.stringify({ error: { code: 'API_UNAVAILABLE', message: 'Impossible de joindre l’API Digital Kiosk.' } }));
      });
      request.pipe(upstream);
      return;
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' });
      response.end();
      return;
    }

    let pathname;
    try {
      pathname = decodeURIComponent(requestUrl.pathname);
    } catch {
      response.writeHead(400);
      response.end();
      return;
    }
    const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const targetPath = path.resolve(staticRoot, relativePath);
    if (targetPath !== staticRoot && !targetPath.startsWith(`${staticRoot}${path.sep}`)) {
      response.writeHead(403);
      response.end();
      return;
    }
    fs.stat(targetPath, (error, details) => {
      if (error || !details.isFile()) {
        response.writeHead(404);
        response.end();
        return;
      }
      response.writeHead(200, {
        'Content-Type': mimeTypes[path.extname(targetPath).toLowerCase()] || 'application/octet-stream',
        'Content-Length': details.size,
        'Cache-Control': targetPath.endsWith('index.html') ? 'no-store' : 'public, max-age=31536000, immutable',
        ...(targetPath.endsWith('index.html') ? {
          'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: http: data: blob:; media-src 'self' https: http: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-src 'none'",
        } : {}),
        'X-Content-Type-Options': 'nosniff',
      });
      if (request.method === 'HEAD') {
        response.end();
        return;
      }
      fs.createReadStream(targetPath).pipe(response);
    });
  });

  playerServer = localServer;

  const listen = (listenPort) => new Promise((resolve, reject) => {
    const onError = (error) => {
      localServer.off('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      localServer.off('error', onError);
      resolve(localServer.address());
    };
    localServer.once('error', onError);
    localServer.once('listening', onListening);
    localServer.listen(listenPort, '127.0.0.1');
  });

  try {
    let address;
    try {
      // CacheStorage is origin-scoped, so keep the configured port when available.
      address = await listen(port);
    } catch (error) {
      if (error.code !== 'EADDRINUSE') throw error;
      address = await listen(0);
    }

    if (!address || typeof address === 'string') {
      throw new Error('Impossible de démarrer le serveur local du Player.');
    }

    const actualPort = address.port;
    if (actualPort !== port) {
      writeConfig({ ...readConfig(), localServerPort: actualPort });
      writePlayerLog(
        'warning',
        `Le port local ${port} est déjà utilisé; le Player utilisera le port ${actualPort}.`,
        'player.network',
      );
    }

    allowedOrigins.add(`http://127.0.0.1:${actualPort}`);
    allowedOrigins.add(`http://localhost:${actualPort}`);
    backendPort = await startPlayerBackend(
      apiBase,
      instanceId,
      [...allowedOrigins].join(','),
    );

    const playerUrl = new URL(`http://127.0.0.1:${actualPort}/`);
    playerUrl.searchParams.set('api', playerUrl.origin);
    playerUrl.searchParams.set('instance', instanceId);
    return playerUrl.toString();
  } catch (error) {
    if (localServer.listening) {
      await new Promise((resolve, reject) => {
        localServer.close((closeError) => closeError ? reject(closeError) : resolve());
      });
    }
    if (playerServer === localServer) {
      playerServer = null;
    }
    throw error;
  }
}

async function resolveConfiguredPlayerUrl(config) {
  const apiBase = configuredApiBase(config);
  const instanceId = sanitizeInstanceId(config?.instanceId || 'windows-player');
  const devUrl = process.env.DIGITAL_KIOSK_PLAYER_APP_URL;
  const builtPagePath = path.join(projectRoot, 'clients', 'player', 'dist', 'index.html');
  if (!devUrl && fs.existsSync(builtPagePath)) {
    if (playerServer) {
      await new Promise((resolve, reject) => playerServer.close((error) => error ? reject(error) : resolve()));
      playerServer = null;
    }
    return startPackagedPlayerServer(apiBase, instanceId, config.localServerPort);
  }
  if (playerServer) {
    await new Promise((resolve, reject) => playerServer.close((error) => error ? reject(error) : resolve()));
    playerServer = null;
  }
  await stopPlayerBackend();
  const playerUrl = new URL(devUrl || 'http://127.0.0.1:5174/');
  if (!['http:', 'https:'].includes(playerUrl.protocol)) {
    throw new Error('L’URL de développement du Player doit utiliser HTTP(S).');
  }
  playerUrl.searchParams.set('api', playerUrl.origin);
  playerUrl.searchParams.set('instance', instanceId);
  return playerUrl.toString();
}

function writeConfig(config) {
  const normalized = normalizeConfig(config);
  fs.writeFileSync(getConfigPath(), JSON.stringify(normalized, null, 2), 'utf-8');
  return normalized;
}

function syncAutoStartSetting(openAtLogin) {
  if (process.platform !== 'win32' && process.platform !== 'darwin') {
    return false;
  }
  try {
    app.setLoginItemSettings({
      openAtLogin: Boolean(openAtLogin),
      openAsHidden: false,
      path: process.execPath,
      args: []
    });
    return true;
  } catch {
    return false;
  }
}

function getDefaultConfig() {
  return normalizeConfig({
    playerUrl: process.env.DIGITAL_KIOSK_API_URL || process.env.DIGITAL_KIOSK_PLAYER_URL || 'http://127.0.0.1:4173',
    instanceId: 'windows-player',
    launchFullscreen: true,
    autoStartOnLogin: getCurrentAutoStartSetting()
  });
}

function readConfig() {
  const defaults = getDefaultConfig();
  const playerUrlOverride = process.env.DIGITAL_KIOSK_PLAYER_API_URL_OVERRIDE;
  try {
    const raw = fs.readFileSync(getConfigPath(), 'utf-8');
    const parsed = JSON.parse(raw);
    const config = normalizeConfig({
      ...defaults,
      ...(parsed && typeof parsed === 'object' ? parsed : {})
    });
    return playerUrlOverride
      ? normalizeConfig({ ...config, playerUrl: playerUrlOverride })
      : config;
  } catch {
    return playerUrlOverride
      ? normalizeConfig({ ...defaults, playerUrl: playerUrlOverride })
      : defaults;
  }
}

async function applyConfigToWindow(config) {
  if (!playerWindow || playerWindow.isDestroyed()) {
    return false;
  }

  const targetUrl = await resolveConfiguredPlayerUrl(config);
  if (config.launchFullscreen) {
    playerWindow.setFullScreen(true);
  } else {
    playerWindow.setFullScreen(false);
  }

  await playerWindow.loadURL(targetUrl).catch((error) => {
    if (!playerWindow || playerWindow.isDestroyed()) return;
    playerWindow.loadURL(createFallbackPage('Player indisponible', `Impossible de charger ${targetUrl}`));
    throw error;
  });

  return true;
}

function createFallbackPage(title, message) {
  return `data:text/html;charset=utf-8,${encodeURIComponent(`
    <html>
      <body style="background:#020617;color:#e2e8f0;font-family:Segoe UI,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
        <div style="max-width:680px;padding:28px;border:1px solid rgba(255,255,255,.12);border-radius:18px;background:rgba(255,255,255,.05)">
          <h1 style="margin-top:0">${escapeHtml(title)}</h1>
          <p>${escapeHtml(message)}</p>
          <p style="opacity:.8">Raccourcis: ${escapeHtml(playerShortcutHelpText(process.platform))}</p>
        </div>
      </body>
    </html>
  `)}`;
}

function readPlayerIdentity(instanceId) {
  let raw;
  try {
    raw = fs.readFileSync(getPlayerStatePath(instanceId), 'utf-8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  const identity = JSON.parse(raw);
  if (identity.tokenEncrypted) {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('Le stockage sécurisé du système est indisponible.');
    }
    return {
      ...identity,
      token: safeStorage.decryptString(Buffer.from(identity.token, 'base64'))
    };
  }
  return identity;
}

function writePlayerIdentity(instanceId, payload) {
  if (!payload || typeof payload !== 'object') {
    return false;
  }

  const record = {
    deviceId: String(payload.deviceId || '').trim(),
    deviceName: String(payload.deviceName || '').trim(),
    token: String(payload.token || '').trim(),
    updatedAt: new Date().toISOString()
  };

  if (!record.deviceId || !record.token) {
    return false;
  }

  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Le stockage sécurisé du système est indisponible ; le jeton du Player n’a pas été enregistré.');
  }
  record.token = safeStorage.encryptString(record.token).toString('base64');
  record.tokenEncrypted = true;
  ensureDir(getPlayerStateDir());
  const identityPath = getPlayerStatePath(instanceId);
  const temporaryPath = `${identityPath}.${process.pid}.tmp`;
  fs.writeFileSync(temporaryPath, JSON.stringify(record, null, 2), { encoding: 'utf-8', mode: 0o600 });
  fs.renameSync(temporaryPath, identityPath);
  fs.chmodSync(identityPath, 0o600);
  return true;
}

function removePlayerIdentity(instanceId) {
  fs.rmSync(getPlayerStatePath(instanceId), { force: true });
  return true;
}

async function createPlayerWindow() {
  const config = readConfig();
  const kioskMode = process.env.DIGITAL_KIOSK_PLAYER_KIOSK === '1';
  const launchFullscreen = config.launchFullscreen || kioskMode;
  const displayBounds = launchFullscreen ? screen.getPrimaryDisplay().bounds : undefined;
  const { bounds: windowBounds, frame } = getPlayerWindowOptions({
    kioskMode,
    launchFullscreen,
    displayBounds,
  });
  playerWindow = new BrowserWindow({
    ...windowBounds,
    frame,
    show: false,
    icon: loadAppIcon(),
    backgroundColor: '#000000',
    autoHideMenuBar: true,
    fullscreen: launchFullscreen,
    kiosk: kioskMode,
    webPreferences: {
      partition: 'persist:digital-kiosk-player',
      preload: path.join(__dirname, 'preload-player.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  const window = playerWindow;
  window.on('closed', () => {
    if (playerWindow === window) playerWindow = null;
  });
  window.webContents.on('did-fail-load', (_event, errorCode, errorDescription, _validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    writePlayerLog(
      'error',
      `Échec de chargement du Player (${errorCode}): ${errorDescription}`,
      'player.navigation',
    );
  });
  window.webContents.on('render-process-gone', (_event, details) => {
    const reason = String(details.reason || 'inconnu');
    const exitCode = Number.isInteger(details.exitCode) ? details.exitCode : 'inconnu';
    const message = `Le moteur du Player s’est arrêté (${reason}, code ${exitCode}).`;
    writePlayerLog('error', message, 'player.renderer');
    if (window.isDestroyed()) return;
    void window.loadURL(createFallbackPage('Player interrompu', message)).catch((error) => {
      const detail = error instanceof Error ? error.message : String(error);
      writePlayerLog(
        'error',
        `Impossible d’afficher le diagnostic du Player: ${detail}`,
        'player.renderer',
      );
    });
  });

  await startPlayerWindow({
    window,
    config: { ...config, launchFullscreen, kioskMode },
    fullscreenBounds: kioskMode ? windowBounds : undefined,
    resolvePlayerUrl: resolveConfiguredPlayerUrl,
    createFallbackPage,
    installNavigationGuards,
    openExternal: (url) => shell.openExternal(url),
    reportOpenExternalError: () => {
      writePlayerLog('error', 'Impossible d’ouvrir le lien externe dans le navigateur système.');
    },
    onError: (error) => {
      writePlayerLog(
        'error',
        error instanceof Error ? error.message : 'Erreur inconnue au démarrage du Player.',
      );
    },
  });
}

app.whenReady().then(() => {
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.stravaxx.digital-kiosk.player');
  }
  app.setName('DK Player');
  writePlayerLog('info', 'Application prête; initialisation de la fenêtre Player.');

  ipcMain.handle('player:identity-load', (_event, instanceId) => readPlayerIdentity(instanceId));
  ipcMain.handle('player:identity-save', (_event, instanceId, payload) => writePlayerIdentity(instanceId, payload));
  ipcMain.handle('player:identity-remove', (_event, instanceId) => removePlayerIdentity(instanceId));
  ipcMain.handle('player:identity-storage-available', () => safeStorage.isEncryptionAvailable());
  ipcMain.handle('player:settings-load', () => readConfig());
  ipcMain.handle('player:settings-save', (_event, payload) => {
    const current = readConfig();
    const next = writeConfig({ ...current, ...(payload && typeof payload === 'object' ? payload : {}) });
    syncAutoStartSetting(next.autoStartOnLogin);
    return next;
  });
  ipcMain.handle('player:settings-apply', () => applyConfigToWindow(readConfig()));

  registerPlayerShortcut(playerShortcuts.quit, () => app.quit());
  registerPlayerShortcut(playerShortcuts.reload, () => playerWindow?.webContents.reloadIgnoringCache());
  registerPlayerShortcut(playerShortcuts.fullscreen, () => {
    if (!playerWindow || playerWindow.isDestroyed()) return;
    playerWindow.setFullScreen(!playerWindow.isFullScreen());
  });

  createPlayerWindow().catch((error) => {
    writePlayerLog(
      'error',
      error instanceof Error ? error.message : 'Erreur inconnue au démarrage du Player.',
    );
    if (playerWindow && !playerWindow.isDestroyed()) {
      playerWindow.loadURL(createFallbackPage(
        'Player indisponible',
        error instanceof Error ? error.message : 'Erreur inconnue.',
      )).catch((fallbackError) => {
        const detail = fallbackError instanceof Error ? fallbackError.message : String(fallbackError);
        writePlayerLog(
          'error',
          `Impossible d’afficher le diagnostic de démarrage: ${detail}`,
          'player.startup',
        );
      });
    }
  });
  syncAutoStartSetting(readConfig().autoStartOnLogin);
});

app.on('window-all-closed', () => {
  app.quit();
});

app.on('will-quit', () => {
  writePlayerLog('info', 'Arrêt de DK Player demandé.');
  globalShortcut.unregisterAll();
  if (playerServer) {
    playerServer.close();
    playerServer = null;
  }
  void stopPlayerBackend();
});