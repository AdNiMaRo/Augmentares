import type { Context } from '@deepseek-ai/cordis';
import type { SessionId } from '@deepseek-ai/dsh-session';
import type { WorkspaceId } from '@deepseek-ai/dsh-workspace';
import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
export interface MoveSessionValue {
    sessionId: SessionId;
    sourceSessionId: SessionId;
    workspaceId: WorkspaceId;
}
/** Host-Remote für das Verschieben von Sessions zwischen Arbeitsbereichen. */
export declare class AugmentaresSessionMoveRemote extends TypertRemoteService {
    static inject: string[];
    constructor(ctx: Context);
    /**
     * Kopiert die Session in den Ziel-Arbeitsbereich (Fork mit cwd-Override),
     * hängt sie dort an und archiviert die Quelle.
     */
    move(sessionId: SessionId, workspaceId: WorkspaceId, signal: AbortSignal): Promise<MoveSessionValue>;
}
export default AugmentaresSessionMoveRemote;
