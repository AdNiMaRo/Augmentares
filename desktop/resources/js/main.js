// Augmentares Desktop (Neutralino): startet den dsh-Web-Server lokal
// (127.0.0.1:3080, Profil augmentares-web), parst den Login-Token aus
// seiner Stdout und navigiert das Fenster zur GUI. Beim Fenster-Schließen
// wird der Server-Prozess beendet.
//
// Voraussetzung: Repo installiert (`bash install.sh` / `npm install` +
// `npm run build` aus dem Repo-Root) und .env mit
// AUGMENTARES_LLM_BASE_URL + AUGMENTARES_LLM_API_KEY gefüllt.

const PORT = 3080;
let serverPid = null;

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

// Repo-Root finden: von NLU_RESOURCE_DIR (…/desktop/resources) nach oben
// gehen, bis package.json + dsh-Binärdatei gefunden sind.
async function findRepoRoot() {
  const { NLU_RESOURCE_DIR } = await Neutralino.os.getEnvirons();
  let dir = NLU_RESOURCE_DIR;
  for (let i = 0; i < 5; i++) {
    const marker = await Neutralino.files.getInfo(`${dir}/node_modules/@deepseek-ai/dsh/lib/bin.js`).catch(() => null);
    if (marker) return dir;
    const parent = dir.replace(/\/[^/]+$/, '');
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

async function startServer(repoRoot) {
  const bin = `${repoRoot}/node_modules/@deepseek-ai/dsh/lib/bin.js`;
  const dshHome = `${await Neutralino.os.getHomeDir()}/.dsh`;
  const command = `DSH_HOME="${dshHome}" node "${bin}" --profile augmentares-web --host 127.0.0.1 --port ${PORT} --no-open`;
  serverPid = await Neutralino.os.spawnProcess(command, {
    cwd: repoRoot,
    interceptOutput: true,
  });
  setStatus(`dsh-Server gestartet (PID ${serverPid}) — warte auf Login-Token …`);
}

Neutralino.events.on('NL_SP_OUTPUT', (evt) => {
  if (!evt.detail || evt.detail.pid !== serverPid) return;
  const line = evt.detail.data || '';
  const match = line.match(/http:\/\/(?:127\.0\.0\.1|localhost):\d+\/\?token=([A-Za-z0-9_-]+)/);
  if (match) {
    window.location.href = `http://127.0.0.1:${PORT}/?token=${match[1]}`;
  } else if (/error|Error|fehlgeschlagen/i.test(line)) {
    showLog(line.trim());
  }
});

Neutralino.events.on('NL_SP_EXIT', (evt) => {
  if (evt.detail && evt.detail.pid === serverPid) {
    setStatus('dsh-Server wurde beendet.');
  }
});

Neutralino.events.on('windowClose', async () => {
  if (serverPid) {
    try { await Neutralino.os.killProcess(serverPid); } catch { /* bereits weg */ }
  }
  Neutralino.app.exit();
});

async function main() {
  await Neutralino.init();
  const repoRoot = await findRepoRoot();
  if (!repoRoot) {
    fail('Repo-Root nicht gefunden. Aus dem Repo-Root `bash install.sh` ausführen, dann neu starten.');
    return;
  }
  setStatus(`Repo: ${repoRoot} — starte dsh-Server …`);
  try {
    await startServer(repoRoot);
  } catch (err) {
    fail('Server konnte nicht gestartet werden.', String(err?.message || err));
  }
}

main();
