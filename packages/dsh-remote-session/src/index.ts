// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Augmentares dsh plugin — Remote-Sessions auf Zielrechnern (Linux zuerst).
//
// Host-Hälfte:
//   1. `augmentaresRemote`-Remote (Agents auflisten, Sessions markieren,
//      Exec/Files/Screenshot/Eingabe, Agent-Download).
//   2. Agent-Hub: Long-Polling-Route `/remote-agent` auf dem dsh-Webserver
//      (Token-geschützt) — Zielrechner melden sich aktiv an.
//   3. Modell-Tools `remote_exec`, `remote_file`, `remote_screenshot`,
//      `remote_input` (Agent oder SSH-Fallback, remote-default in
//      Remote-Sessions).
//
// Die UI (Kontextmenü, Dialoge, Badge) lebt in der Browser-Hälfte
// (src/client.js). Die Zielbindung liegt in einem Sidecar-Store, weil der
// Session-Header keine erweiterbare Klassifizierung kennt.

import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Context } from '@deepseek-ai/cordis';
import type {} from '@deepseek-ai/dsh-host-webserver';
import { AGENT_ROUTE } from './hub.js';
import { AugmentaresRemote, hub, initRemoteState } from './remote.js';
import { remoteExecTool, remoteFileTool, remoteInputTool, remoteScreenshotTool } from './tools.js';

export const name = 'augmentares-remote-session';
export const inject = ['tools'];

export function apply(ctx: Context): void {
  const baseDir = join(process.env.DSH_HOME ?? join(homedir(), '.dsh-home'), 'remote');
  initRemoteState(baseDir);
  if (hub === undefined) throw new Error('Remote-Hub konnte nicht initialisiert werden.');
  const activeHub = hub;
  ctx.plugin(AugmentaresRemote);
  ctx.effect(() => ctx.tools.register(remoteExecTool), 'remote-session: remote_exec');
  ctx.effect(() => ctx.tools.register(remoteFileTool), 'remote-session: remote_file');
  ctx.effect(() => ctx.tools.register(remoteScreenshotTool), 'remote-session: remote_screenshot');
  ctx.effect(() => ctx.tools.register(remoteInputTool), 'remote-session: remote_input');
  // Agent-Hub an den dsh-Webserver hängen (nur wenn webServer verfügbar ist,
  // z. B. im Web-Profil). Der Handler ist Token-geschützt.
  ctx.inject(['webServer'], (webCtx) => {
    void activeHub.ensureToken();
    return webCtx.webServer.register({
      kind: 'prefix',
      path: AGENT_ROUTE,
      auth: 'anonymous',
      handler: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => activeHub.handle(req, res),
    });
  });
}
