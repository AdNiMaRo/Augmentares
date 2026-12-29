// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Augmentares dsh plugin — Session-Verschieben zwischen Arbeitsbereichen.
// Host-Hälfte registriert den `augmentaresSessionMove`-Remote; die UI
// (Menüpunkt in der linken Sidebar) lebt in der Browser-Hälfte.
import { AugmentaresSessionMoveRemote } from './remote.js';
export const name = 'augmentares-session-move';
export const inject = ['agents', 'agentDefaultModel', 'sessionQuery', 'workspaceRegistry'];
export function apply(ctx) {
    ctx.plugin(AugmentaresSessionMoveRemote);
}
//# sourceMappingURL=index.js.map