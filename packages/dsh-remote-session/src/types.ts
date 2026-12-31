// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Gemeinsame Typen des Remote-Session-Features (Host + Agent-Protokoll).

/** Fähigkeiten, die ein Agent beim Announce meldet. */
export interface AgentCapabilities {
  exec: boolean;
  files: boolean;
  screen: { screenshot: boolean; input: boolean };
  sudo: boolean;
  shell: string;
}

/** Vom Agent beim Announce gemeldete Identität. */
export interface AgentInfo {
  id: string;
  name: string;
  hostname: string;
  cwd: string;
  version: string;
  capabilities: AgentCapabilities;
  announcedAt: string;
}

/** AgentInfo plus Live-Status (Poll-Heartbeat). */
export interface AgentStatus extends AgentInfo {
  online: boolean;
  lastSeen: string;
}

/** Job-Typen, die der Host per Long-Poll an den Agent schickt. */
export type AgentJob =
  | { type: 'ping'; requestId: string }
  | { type: 'exec'; requestId: string; command: string; cwd?: string; timeoutMs?: number; privileged?: boolean }
  | { type: 'readFile'; requestId: string; path: string; privileged?: boolean }
  | { type: 'writeFile'; requestId: string; path: string; contentBase64: string; privileged?: boolean }
  | { type: 'screenshot'; requestId: string }
  | { type: 'input'; requestId: string; action: 'key' | 'mouse'; keys?: string; x?: number; y?: number; button?: number; clicks?: number };

/** Ergebnis eines exec-Jobs (Agent → Host). */
export interface ExecResult {
  ok: boolean;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  truncated: boolean;
  timedOut: boolean;
  cwd: string;
  privileged: boolean;
}

/** Ergebnis eines readFile-Jobs. */
export interface ReadFileResult {
  ok: true;
  path: string;
  bytes: number;
  dataBase64: string;
}

/** Ergebnis eines writeFile-Jobs. */
export interface WriteFileResult {
  ok: true;
  path: string;
  bytes: number;
}

/** Ergebnis eines screenshot-Jobs. */
export interface ScreenshotResult {
  ok: true;
  mime: string;
  dataBase64: string;
}

/** Ergebnis eines input-Jobs. */
export interface InputResult {
  ok: true;
  action: 'key' | 'mouse';
}

/** Diskriminierte Ergebnisse der Agent-API (ohne Fehlerpfad). */
export type AgentResult = ExecResult | ReadFileResult | WriteFileResult | ScreenshotResult | InputResult;

/** Fehlerergebnis eines Jobs. */
export interface AgentErrorResult {
  ok: false;
  code: string;
  message: string;
}

/** Transport einer Remote-Session. */
export type RemoteTransport = 'agent' | 'ssh';

/** Sidecar-Metadaten einer Remote-Session (Session-Header bleibt lokal). */
export interface RemoteSessionMeta {
  sessionId: string;
  name: string;
  transport: RemoteTransport;
  /** Agent-ID (transport 'agent'). */
  agentId?: string;
  /** SSH-Destination, z. B. 'user@host' oder 'alias' (transport 'ssh'). */
  sshDestination?: string;
  /** Arbeitsverzeichnis auf dem Zielrechner. */
  remoteCwd: string;
  createdAt: string;
  updatedAt: string;
}
