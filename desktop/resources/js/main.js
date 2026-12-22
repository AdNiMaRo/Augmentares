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
let logPath = '';
const startTime = Date.now();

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
  // WICHTIG: keine `envs`-Option — TinyProcessLib ersetzt damit die GANZE
  // Umgebung des Childs (kein PATH mehr), dann findet die Shell `node`
  // (liegt in ~/.nvm/...) nicht und der Prozess stirbt lautlos.
  // dsh nutzt per Default ~/.dsh — genau dort liegt das Profil.
  const options = { cwd: repoRoot };
  let home = '';
  try {
    const envs = await Neutralino.os.getEnvs();
    home = envs.HOME || '';
  } catch { /* Logdatei landet dann im Repo-Root */ }
  logPath = home ? `${home}/.dsh/augmentares-desktop.log` : `${repoRoot}/.augmentares-desktop.log`;
  const command = `node "${bin}" --profile augmentares-web --host 127.0.0.1 --port ${currentPort} --no-open > "${logPath}" 2>&1`;
  const spawned = await Neutralino.os.spawnProcess(command, options);
  serverId = spawned.id;
  serverPid = spawned.pid;
  setStatus(`dsh-Server gestartet (PID ${serverPid}, Port ${currentPort}) — warte auf Login-Token …`);
  pollForToken();
}

async function readLogTail(maxLines = 12) {
  try {
    const text = await Neutralino.filesystem.readFile(logPath);
    const lines = String(text || '').trim().split('\n').filter(Boolean);
    return lines.slice(-maxLines).join('\n');
  } catch {
    return '(Logdatei noch nicht lesbar)';
  }
}

async function pollForToken() {
  while (!tokenReceived) {
    await new Promise((r) => setTimeout(r, 400));
    if (tokenReceived) return;
    let text = '';
    try { text = await Neutralino.filesystem.readFile(logPath); } catch { continue; }
    const match = String(text).match(/http:\/\/(?:127\.0\.0\.1|localhost):(\d+)\/\?token=([A-Za-z0-9_-]+)/);
    if (match) {
      tokenReceived = true;
      window.location.href = `http://127.0.0.1:${match[1]}/?token=${match[2]}`;
      return;
    }
    if (Date.now() - startTime > 20000) {
      setStatus('Kein Login-Token — Server-Ausgabe:');
      showLog(await readLogTail());
      return;
    }
  }
}

Neutralino.events.on('spawnedProcess', (evt) => {
  const detail = evt.detail || {};
  if (!serverId || detail.id !== serverId) return;
  if (detail.action !== 'exit') return; // Output kommt per Logdatei-Polling
  if (!tokenReceived && attempts < MAX_ATTEMPTS) {
    // Sofort-Exit (z. B. Port belegt): nächsten Port versuchen.
    currentPort++;
    serverId = null;
    setStatus(`Server beendet (Code ${detail.data}) — versuche Port ${currentPort} …`);
    setTimeout(() => startServer(currentRepoRoot).catch((err) => fail('Start fehlgeschlagen.', String(err?.message || err))), 500);
    return;
  }
  if (!tokenReceived) {
    setStatus(`dsh-Server wurde beendet (Code ${detail.data}).`);
    readLogTail().then(showLog);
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
  } catch (err) {
    fail('Start fehlgeschlagen.', String(err?.message || err));
  }
}

main();
