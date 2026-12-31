// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// SSH-Transport als Alternative zum Agent-Long-Polling.
//
// Bewusst ohne Vendor-Abhängigkeit: `ssh` wird direkt gespawnt
// (BatchMode, StrictHostKeyChecking, ConnectTimeout). Befehle laufen
// über `bash -s` per stdin, damit keine Shell-Interpolation auf dem Weg
// stattfindet. Dateien: `cat` für Lesen, Temp-Datei + `mv` für Schreiben.
// Die Ausgabe ist gedeckelt (1 MiB pro Stream) und mit Timeout versehen.

import { spawn } from 'node:child_process';

export const SSH_MAX_OUTPUT_BYTES = 1_048_576;
export const SSH_DEFAULT_TIMEOUT_MS = 120_000;
export const SSH_MAX_TIMEOUT_MS = 600_000;

export interface SshDestination {
  /** Ziel in der Form 'user@host', 'host' oder 'alias'. */
  target: string;
  port?: number;
  identityFile?: string;
}

export function parseDestination(destination: string): SshDestination {
  const trimmed = destination.trim();
  if (trimmed === '') throw new Error('SSH-Destination ist leer');
  const at = trimmed.indexOf('@');
  if (at >= 0) {
    // 'user@host' oder 'user@host:port' — Port nur nach dem '@' trennen.
    const afterAt = trimmed.slice(at + 1);
    const colon = afterAt.lastIndexOf(':');
    if (colon > 0 && /^\d+$/.test(afterAt.slice(colon + 1))) {
      return { target: trimmed.slice(0, at + 1 + colon), port: Number(afterAt.slice(colon + 1)) };
    }
    return { target: trimmed };
  }
  const match = trimmed.match(/^([^:]+):(\d+)$/);
  if (match !== null) return { target: match[1], port: Number(match[2]) };
  return { target: trimmed };
}

function sshArgs(destination: SshDestination): string[] {
  const args = [
    '-o', 'BatchMode=yes',
    '-o', 'StrictHostKeyChecking=yes',
    '-o', 'ConnectTimeout=10',
  ];
  if (destination.port !== undefined) args.push('-p', String(destination.port));
  if (destination.identityFile !== undefined) args.push('-i', destination.identityFile);
  args.push(destination.target);
  return args;
}

export interface SshExecResult {
  ok: boolean;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  truncated: boolean;
  timedOut: boolean;
}

/**
 * Führt `bash -s` auf dem Ziel aus und schickt `stdinParts` nacheinander
 * per stdin (Script zuerst, dann optionale Daten). Der Remote-Script
 * liest stdin mit `cat`, daher bleibt die Reihenfolge erhalten.
 */
function runRemoteScript(destination: SshDestination, stdinParts: (string | Buffer)[], timeoutMs: number): Promise<SshExecResult> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn('ssh', [...sshArgs(destination), 'bash -s'], { stdio: ['pipe', 'pipe', 'pipe'] });
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let truncated = false;
    let timedOut = false;
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      killTimer = setTimeout(() => child.kill('SIGKILL'), 2_000);
    }, timeoutMs);
    child.stdout.on('data', (chunk: Buffer) => {
      if (stdoutBytes < SSH_MAX_OUTPUT_BYTES) {
        const room = SSH_MAX_OUTPUT_BYTES - stdoutBytes;
        stdoutChunks.push(chunk.subarray(0, room));
        stdoutBytes += Math.min(chunk.length, room);
        if (chunk.length > room) truncated = true;
      } else {
        truncated = true;
      }
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderrBytes < SSH_MAX_OUTPUT_BYTES) {
        const room = SSH_MAX_OUTPUT_BYTES - stderrBytes;
        stderrChunks.push(chunk.subarray(0, room));
        stderrBytes += Math.min(chunk.length, room);
        if (chunk.length > room) truncated = true;
      } else {
        truncated = true;
      }
    });
    child.on('error', rejectPromise);
    child.on('close', (code) => {
      clearTimeout(timer);
      if (killTimer !== undefined) clearTimeout(killTimer);
      resolvePromise({
        ok: !timedOut && code === 0,
        exitCode: timedOut ? null : code,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
        truncated,
        timedOut,
      });
    });
    for (const part of stdinParts) child.stdin.write(part);
    child.stdin.end();
  });
}

function boundTimeout(timeoutMs: number): number {
  return Math.min(Math.max(timeoutMs, 1_000), SSH_MAX_TIMEOUT_MS);
}

/** Single-Quote-Escaping für die Shell (sicher für $, Backticks, Leerzeichen). */
export function shQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** Befehl im Remote-Arbeitsverzeichnis ausführen (bash -s per stdin). */
export async function sshExec(destination: string, command: string, remoteCwd: string, timeoutMs = SSH_DEFAULT_TIMEOUT_MS): Promise<SshExecResult> {
  // Das Kommando läuft als stdin-Fortsetzung des inneren `bash -s` — also
  // wortgetreu, ohne Interpolation durch die äußere Shell.
  const prelude = `set -u\ncd -- ${shQuote(remoteCwd)} || exit 127\nexec bash -s\n`;
  return runRemoteScript(parseDestination(destination), [prelude, command], boundTimeout(timeoutMs));
}

/** Datei vom Ziel lesen. */
export async function sshReadFile(destination: string, remotePath: string, timeoutMs = 60_000): Promise<Buffer> {
  const script = `cat -- ${shQuote(remotePath)}`;
  const result = await runRemoteScript(parseDestination(destination), [script], boundTimeout(timeoutMs));
  if (!result.ok) {
    throw new Error(`ssh cat ${remotePath} fehlgeschlagen (Exit ${result.exitCode}): ${result.stderr.trim()}`);
  }
  return Buffer.from(result.stdout, 'utf8');
}

/** Datei auf dem Ziel atomar schreiben (Temp-Datei + mv, Inhalt per stdin). */
export async function sshWriteFile(destination: string, remotePath: string, content: Buffer, timeoutMs = 60_000): Promise<void> {
  const tmp = `${remotePath}.augmentares-tmp-${process.pid}`;
  const script = [
    'set -e',
    `mkdir -p -- "$(dirname -- ${shQuote(remotePath)})"`,
    `cat > ${shQuote(tmp)}`,
    `mv -- ${shQuote(tmp)} ${shQuote(remotePath)}`,
    '',
  ].join('\n');
  const result = await runRemoteScript(parseDestination(destination), [script, content], boundTimeout(timeoutMs));
  if (!result.ok) {
    throw new Error(`ssh write ${remotePath} fehlgeschlagen (Exit ${result.exitCode}): ${result.stderr.trim()}`);
  }
}
