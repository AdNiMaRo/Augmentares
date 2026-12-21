// Augmentares Desktop (Neutralino): startet den dsh-Web-Server lokal
// (127.0.0.1:3080, Profil augmentares-web), parst den Login-Token aus
// seiner Stdout und navigiert das Fenster zur GUI. Beim Fenster-Schließen
// wird der Server-Prozess beendet.
//
// Neutralino-6-API-Hinweise (alle gegen lib 6.11.0 + native Quelle geprüft):
// - spawnProcess liefert {id, pid}; Events kommen als 'spawnedProcess'
//   mit detail {id, action: 'stdOut'|'stdErr'|'exit', data} — kein
//   NL_SP_OUTPUT/NL_SP_EXIT.
// - Kein Shell: kein `DSH_HOME=…`-Prefix im Command, stattdessen `envs`.
// - Namespace heißt `filesystem`, Env-Helfer `getEnv`/`getEnvs`.
//
// Voraussetzung: Repo installiert (`bash install.sh` / `npm install` +
// `npm run build` aus dem Repo-Root) und .env mit
// AUGMENTARES_LLM_BASE_URL + AUGMENTARES_LLM_API_KEY gefüllt.

const PORT = 3080;
let currentPort = PORT;
let currentRepoRoot = '';
let attempts = 0;
const MAX_ATTEMPTS = 5;
let tokenReceived = false;
let serverId = null; // virtuelle Prozess-ID (für spawnedProcess-Events)
let serverPid = null; // OS-PID
let outputBuffer = '';
let logLines = 0;

const $status = document.getElementById('status');
const $log = document.getElementById('log');

function showLog(text) {
  $log.hidden = false;
  $log.textContent += text + '\n';
  $log.scrollTop = $log.scrollHeight;
}

function setStatus(text) {
  $status.textContent = text;
}

function fail(message, detail) {
  setStatus('Start fehlgeschlagen.');
  if (detail) showLog(detail);
  const p = document.createElement('p');
  p.textContent = message;
  document.querySelector('.box').appendChild(p);
}

let lastProbeError = '';
async function pathExists(path) {
  try {
    await Neutralino.filesystem.getStats(path);
    return true;
  } catch (err) {
    lastProbeError = `${path} → ${err?.code || ''} ${err?.message || err}`;
    return false;
  }
}

// Repo-Root finden: von mehreren Kandidaten (NL_CWD ist im Dev-Modus
// das desktop/-Verzeichnis, NLU_RESOURCE_DIR wird in v6 nicht gesetzt)
// nach oben gehen, bis die dsh-Binärdatei gefunden ist.
async function findRepoRoot() {
  const candidates = [];
  try {
    const envs = await Neutralino.os.getEnvs();
    if (envs.NLU_RESOURCE_DIR) candidates.push(envs.NLU_RESOURCE_DIR);
    if (envs.HOME) candidates.push(`${envs.HOME}/Work/Augmentares`);
  } catch { /* unten Fallback auf Globals */ }
  for (const key of ['NLU_RESOURCE_DIR', 'NL_CWD', 'NL_PATH']) {
    if (window[key] && !candidates.includes(window[key])) candidates.push(window[key]);
  }
  for (const start of candidates) {
    let dir = String(start).replace(/\/$/, '');
    for (let i = 0; i < 6; i++) {
      if (await pathExists(`${dir}/node_modules/@deepseek-ai/dsh/lib/bin.js`)) return dir;
      const parent = dir.replace(/\/[^/]+$/, '');
      if (parent === dir || parent === '') break;
      dir = parent;
    }
  }
  return null;
}

async function startServer(repoRoot) {
  attempts++;
  const bin = `${repoRoot}/node_modules/@deepseek-ai/dsh/lib/bin.js`;
  const command = `node "${bin}" --profile augmentares-web --host 127.0.0.1 --port ${currentPort} --no-open`;
  const options = { cwd: repoRoot };
  try {
    const envs = await Neutralino.os.getEnvs();
    if (envs.HOME) options.envs = { DSH_HOME: `${envs.HOME}/.dsh` };
  } catch { /* ohne DSH_HOME nutzt dsh seinen Default */ }
  const spawned = await Neutralino.os.spawnProcess(command, options);
  serverId = spawned.id;
  serverPid = spawned.pid;
  setStatus(`dsh-Server gestartet (PID ${serverPid}, Port ${currentPort}) — warte auf Login-Token …`);
}

Neutralino.events.on('spawnedProcess', (evt) => {
  const detail = evt.detail || {};
  if (!serverId || detail.id !== serverId) return;
  if (detail.action === 'exit') {
    if (!tokenReceived && attempts < MAX_ATTEMPTS) {
      // Sofort-Exit (z. B. Port belegt): nächsten Port versuchen.
      currentPort++;
      serverId = null;
      setStatus(`Server beendet (Code ${detail.data}) — versuche Port ${currentPort} …`);
      setTimeout(() => startServer(currentRepoRoot).catch((err) => fail('Start fehlgeschlagen.', String(err?.message || err))), 500);
      return;
    }
    setStatus(`dsh-Server wurde beendet (Code ${detail.data}).`);
    showLog('Server-Exit. Ausgabe oben prüfen: Port belegt? Profil vorhanden?');
    return;
  }
  if (detail.action !== 'stdOut' && detail.action !== 'stdErr') return;
  const chunk = String(detail.data || '');
  // Ersten Output immer zeigen — sonst hängt der Start stumm.
  if (logLines < 12) {
    for (const line of chunk.split('\n')) {
      if (line.trim()) { showLog(line.trim()); logLines++; }
    }
  }
  outputBuffer = (outputBuffer + chunk).slice(-8192);
  const match = outputBuffer.match(/http:\/\/(?:127\.0\.0\.1|localhost):(\d+)\/\?token=([A-Za-z0-9_-]+)/);
  if (match) {
    tokenReceived = true;
    window.location.href = `http://127.0.0.1:${match[1]}/?token=${match[2]}`;
  }
});

Neutralino.events.on('windowClose', async () => {
  if (serverId) {
    try { await Neutralino.os.updateSpawnedProcess(serverId, 'exit'); } catch { /* bereits weg */ }
  }
  Neutralino.app.exit();
});

async function main() {
  try {
    await Neutralino.init();
    const repoRoot = await findRepoRoot();
    if (!repoRoot) {
      const hints = [
        `NL_CWD=${window.NL_CWD || '?'}`,
        `NL_PATH=${window.NL_PATH || '?'}`,
        `NLU_RESOURCE_DIR=${window.NLU_RESOURCE_DIR || '?'}`,
      ].join(' · ');
      fail('Repo-Root nicht gefunden. Aus dem Repo-Root `bash install.sh` ausführen, dann neu starten.', `${hints}\nProbe: ${lastProbeError || 'keine'}`);
      return;
    }
    setStatus(`Repo: ${repoRoot} — starte dsh-Server …`);
    currentRepoRoot = repoRoot;
    await startServer(repoRoot);
    setTimeout(() => {
      if (serverId) setStatus('Kein Login-Token nach 20 s — Server-Ausgabe oben prüfen.');
    }, 20000);
  } catch (err) {
    fail('Start fehlgeschlagen.', String(err?.message || err));
  }
}

main();
