// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Augmentares dsh plugin — Session-Verschieben zwischen Arbeitsbereichen.
// Host-Hälfte registriert den `augmentaresSessionMove`-Remote; die UI
// (Menüpunkt in der linken Sidebar) lebt in der Browser-Hälfte.

import type { Context } from '@deepseek-ai/cordis';
import { AugmentaresSessionMoveRemote } from './remote.js';

export const name = 'augmentares-session-move';
export const inject = ['agents', 'agentDefaultModel', 'sessionQuery', 'workspaceRegistry'];

export function apply(ctx: Context): void {
  ctx.plugin(AugmentaresSessionMoveRemote);
}
