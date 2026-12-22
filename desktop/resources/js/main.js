// Augmentares Desktop (Neutralino): Der dsh-Web-Server wird von
// augmentares-app.sh aus der Shell gestartet und schreibt seinen
// Login-Token in ~/.dsh/augmentares-desktop.log. Diese Seite pollt
// die Datei und navigiert das Fenster zur GUI.
//
// Bewusst kein spawnProcess aus der App: der Spawn aus dem
// Window-Modus stirbt auf manchen Systemen lautlos (leere
// Logdatei, kein Prozess). Die Shell-Variante ist bewiesen.
//
// Neutralino-6-API: Namespace `filesystem`, `os.getEnvs()`.

const $status = document.getElementById('status');
const $log = document.getElementById('log');
const startTime = Date.now();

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

async function logPath() {
  try {
    const envs = await Neutralino.os.getEnvs();
    if (envs.HOME) return `${envs.HOME}/.dsh/augmentares-desktop.log`;
  } catch { /* unten Fehler */ }
  return null;
}

async function pollForToken(path) {
  while (true) {
    await new Promise((r) => setTimeout(r, 400));
    let text = '';
    try { text = await Neutralino.filesystem.readFile(path); } catch { continue; }
    const match = String(text).match(/http:\/\/(?:127\.0\.0\.1|localhost):(\d+)\/\?token=([A-Za-z0-9_-]+)/);
    if (match) {
      window.location.href = `http://127.0.0.1:${match[1]}/?token=${match[2]}`;
      return;
    }
    if (Date.now() - startTime > 30000) {
      setStatus('Kein Login-Token — Server-Ausgabe:');
      const lines = String(text).trim().split('\n').filter(Boolean);
      showLog(lines.length ? lines.slice(-12).join('\n') : '(Logdatei leer — wurde die App über ./augmentares-app.sh gestartet?)');
      return;
    }
  }
}

async function main() {
  try {
    await Neutralino.init();
    const path = await logPath();
    if (!path) {
      fail('HOME unbekannt — Server-Logdatei nicht auffindbar.', `NL_CWD=${window.NL_CWD || '?'}`);
      return;
    }
    setStatus(`Warte auf Login-Token (${path}) …`);
    await pollForToken(path);
  } catch (err) {
    fail('Start fehlgeschlagen.', String(err?.message || err));
  }
}

Neutralino.events.on('windowClose', () => {
  Neutralino.app.exit();
});

main();
