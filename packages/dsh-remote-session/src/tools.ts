// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Modell-Tools für Remote-Sessions: Befehle, Dateien und Bildschirm laufen
// auf dem Zielrechner (Agent-Long-Polling oder SSH-Fallback). Die Tools
// lösen die Zielbindung über die Session des Aufrufs auf — eine
// Remote-Session ist damit remote-default, lokale Befehle gehen weiterhin
// über das normale `bash`-Tool.

import { randomUUID } from 'node:crypto';
import { defineTool, type ToolRunContext } from '@deepseek-ai/dsh-tools';
import { hub, registry } from './remote.js';
import { sshExec, sshReadFile, sshWriteFile } from './ssh.js';
import type { AgentJob, AgentErrorResult, ExecResult, ReadFileResult, ScreenshotResult, WriteFileResult } from './types.js';

async function resolveMeta(exec: ToolRunContext) {
  const sessionId = exec.agent?.id;
  if (sessionId === undefined || registry === undefined) {
    throw new Error('Remote-Tools brauchen eine Session mit Remote-Bindung (Remote-Session aus dem Kontextmenü anlegen).');
  }
  const meta = await registry.get(sessionId);
  if (meta === undefined) {
    throw new Error(`Session ${sessionId} ist keine Remote-Session — keine Zielbindung vorhanden.`);
  }
  return meta;
}

function isErrorResult(value: unknown): value is AgentErrorResult {
  return typeof value === 'object' && value !== null && (value as { ok?: unknown }).ok === false && 'code' in value;
}

async function agentRequest<T>(agentId: string, job: AgentJob, timeoutMs: number): Promise<T> {
  if (hub === undefined) throw new Error('Remote-Hub ist nicht initialisiert.');
  const result = await hub.request<T | AgentErrorResult>(agentId, job, timeoutMs);
  if (isErrorResult(result)) {
    throw new Error(`Remote-Fehler (${result.code}): ${result.message}`);
  }
  return result as T;
}

export const remoteExecTool = defineTool({
  name: 'remote_exec',
  description: 'Führt einen Shell-Befehl im Arbeitsverzeichnis der Remote-Session auf dem Zielrechner aus (Agent oder SSH). Standard in Remote-Sessions; für lokale Befehle das `bash`-Tool nutzen. `privileged: true` läuft nur mit sudo -n und nur, wenn der Agent sudo nicht-interaktiv erlaubt.',
  host: 'independent',
  parameters: {
    command: { type: 'string', required: true, description: 'Shell-Befehl (bash -c).' },
    cwd: { type: 'string', description: 'Arbeitsverzeichnis auf dem Ziel (Standard: Remote-Arbeitsverzeichnis der Session).' },
    timeoutMs: { type: 'number', description: 'Timeout in ms (Standard 120000, max 600000).' },
    privileged: { type: 'boolean', description: 'Mit sudo -n ausführen (nur wenn der Agent sudo erlaubt).' },
  },
  output: {
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ok: { type: 'boolean' , required: true },
        exitCode: { type: 'json' , required: true },
        stdout: { type: 'string' , required: true },
        stderr: { type: 'string' , required: true },
        timedOut: { type: 'boolean' , required: true },
        truncated: { type: 'boolean' , required: true },
        cwd: { type: 'string' , required: true },
        transport: { type: 'string' , required: true },
        privileged: { type: 'boolean' , required: true },
      },
    },
    render: (_args, value) => [{ type: 'text', text: `exit ${value.exitCode ?? 'timeout'} · ${value.transport}${value.privileged ? ' · sudo' : ''} · ${value.cwd}\n${value.stdout}${value.stderr ? `\n[stderr]\n${value.stderr}` : ''}`.trim() }],
  },
  async execute(args, exec) {
    const meta = await resolveMeta(exec);
    const timeoutMs = Math.min(Math.max(args.timeoutMs ?? 120_000, 1_000), 600_000);
    if (meta.transport === 'agent') {
      if (meta.agentId === undefined) throw new Error('Remote-Session hat keine Agent-ID.');
      const result = await agentRequest<ExecResult>(meta.agentId, {
        type: 'exec', requestId: randomUUID(), command: args.command, cwd: args.cwd, timeoutMs, privileged: args.privileged,
      }, timeoutMs + 10_000);
      return { ...result, transport: 'agent' };
    }
    if (meta.sshDestination === undefined) throw new Error('Remote-Session hat keine SSH-Destination.');
    const result = await sshExec(meta.sshDestination, args.command, args.cwd ?? meta.remoteCwd, timeoutMs);
    return {
      ok: result.ok, exitCode: result.exitCode, stdout: result.stdout, stderr: result.stderr,
      timedOut: result.timedOut, truncated: result.truncated, cwd: args.cwd ?? meta.remoteCwd,
      transport: 'ssh', privileged: false,
    };
  },
});

export const remoteFileTool = defineTool({
  name: 'remote_file',
  description: 'Liest oder schreibt eine Datei auf dem Zielrechner der Remote-Session (Agent oder SSH). Pfade sind relativ zum Remote-Arbeitsverzeichnis; Inhalte werden als UTF-8-Text übergeben.',
  host: 'independent',
  parameters: {
    op: { type: 'string', required: true, enum: ['read', 'write'] },
    path: { type: 'string', required: true, description: 'Pfad auf dem Ziel (relativ zum Remote-Arbeitsverzeichnis).' },
    content: { type: 'string', description: 'Inhalt für op=write (UTF-8).' },
  },
  output: {
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ok: { type: 'boolean' , required: true },
        path: { type: 'string' , required: true },
        bytes: { type: 'number' , required: true },
        content: { type: 'string' },
        transport: { type: 'string' , required: true },
      },
    },
    render: (_args, value) => [{ type: 'text', text: value.content !== undefined ? value.content : `${value.path} (${value.bytes} Bytes, ${value.transport})` }],
  },
  async execute(args, exec) {
    const meta = await resolveMeta(exec);
    if (args.op === 'read') {
      if (meta.transport === 'agent') {
        if (meta.agentId === undefined) throw new Error('Remote-Session hat keine Agent-ID.');
        const result = await agentRequest<ReadFileResult>(meta.agentId, { type: 'readFile', requestId: randomUUID(), path: args.path }, 70_000);
        return { ok: true, path: result.path, bytes: result.bytes, content: Buffer.from(result.dataBase64, 'base64').toString('utf8'), transport: 'agent' };
      }
      if (meta.sshDestination === undefined) throw new Error('Remote-Session hat keine SSH-Destination.');
      const data = await sshReadFile(meta.sshDestination, args.path);
      return { ok: true, path: args.path, bytes: data.length, content: data.toString('utf8'), transport: 'ssh' };
    }
    if (typeof args.content !== 'string') throw new Error('op=write braucht "content".');
    const contentBuffer = Buffer.from(args.content, 'utf8');
    if (meta.transport === 'agent') {
      if (meta.agentId === undefined) throw new Error('Remote-Session hat keine Agent-ID.');
      const result = await agentRequest<WriteFileResult>(meta.agentId, { type: 'writeFile', requestId: randomUUID(), path: args.path, contentBase64: contentBuffer.toString('base64') }, 70_000);
      return { ok: true, path: result.path, bytes: result.bytes, transport: 'agent' };
    }
    if (meta.sshDestination === undefined) throw new Error('Remote-Session hat keine SSH-Destination.');
    await sshWriteFile(meta.sshDestination, args.path, contentBuffer);
    return { ok: true, path: args.path, bytes: contentBuffer.length, transport: 'ssh' };
  },
});

export const remoteScreenshotTool = defineTool({
  name: 'remote_screenshot',
  description: 'Nimmt einen Screenshot des Ziel-Displays der Remote-Session (Agent, scrot/import) und gibt ihn als PNG zurück. Nur bei Agent-Transport und vorhandenem DISPLAY.',
  host: 'independent',
  parameters: {},
  output: {
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ok: { type: 'boolean', required: true },
        mime: { type: 'string', required: true },
        dataBase64: { type: 'string', required: true },
      },
    },
    render: (_args, value) => [{ type: 'text', text: `Screenshot (${value.mime}, ${value.dataBase64.length} Base64-Zeichen)` }],
  },
  async execute(_args, exec) {
    const meta = await resolveMeta(exec);
    if (meta.transport !== 'agent' || meta.agentId === undefined) {
      throw new Error('Screenshot ist nur bei Agent-Transport verfügbar (SSH hat kein Display).');
    }
    return agentRequest<ScreenshotResult>(meta.agentId, { type: 'screenshot', requestId: randomUUID() }, 40_000);
  },
});

export const remoteInputTool = defineTool({
  name: 'remote_input',
  description: 'Steuert Tastatur oder Maus des Ziel-Displays der Remote-Session (Agent, xdotool). Nur bei Agent-Transport und vorhandenem DISPLAY. key: xdotool-Schlüsselbezeichner (z. B. "ctrl+c", "Return"); mouse: Koordinaten plus optionaler Klick.',
  host: 'independent',
  parameters: {
    action: { type: 'string', required: true, enum: ['key', 'mouse'] },
    keys: { type: 'string', description: 'Für action=key: xdotool-Schlüssel, Leerzeichen-getrennt.' },
    x: { type: 'number', description: 'Für action=mouse: X-Koordinate.' },
    y: { type: 'number', description: 'Für action=mouse: Y-Koordinate.' },
    button: { type: 'number', description: 'Für action=mouse: Maustaste (1=links, 2=Mitte, 3=rechts).' },
    clicks: { type: 'number', description: 'Für action=mouse: Klickanzahl (Standard 1).' },
  },
  output: {
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ok: { type: 'boolean', required: true },
        action: { type: 'string', required: true },
      },
    },
    render: (_args, value) => [{ type: 'text', text: `Eingabe "${value.action}" ausgeführt.` }],
  },
  async execute(args, exec) {
    const meta = await resolveMeta(exec);
    if (meta.transport !== 'agent' || meta.agentId === undefined) {
      throw new Error('Bildschirmsteuerung ist nur bei Agent-Transport verfügbar.');
    }
    return agentRequest<{ ok: boolean; action: string }>(meta.agentId, {
      type: 'input', requestId: randomUUID(), action: args.action, keys: args.keys, x: args.x, y: args.y, button: args.button, clicks: args.clicks,
    }, 20_000);
  },
});
