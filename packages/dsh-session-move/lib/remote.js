// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Remote-Namespace `augmentaresSessionMove` — Session in einen anderen
// Arbeitsbereich „verschieben“.
//
// dsh bindet eine Session unumkehrbar an ihr `header.cwd` (attachSession
// validiert `cwd == workspace.path`, Forks erben das cwd). Ein echtes
// Umhängen ohne Invariantenbruch ist daher nur als Kopie möglich:
// Fork mit `meta.cwd = Zielpfad`, Attach an das Ziel-Workspace, danach
// Archivierung der Quelle. Die neue Session trägt die komplette
// Verlaufshistorie (Fork-Seed), bekommt aber eine neue ID.
var __runInitializers = (this && this.__runInitializers) || function (thisArg, initializers, value) {
    var useValue = arguments.length > 2;
    for (var i = 0; i < initializers.length; i++) {
        value = useValue ? initializers[i].call(thisArg, value) : initializers[i].call(thisArg);
    }
    return useValue ? value : void 0;
};
var __esDecorate = (this && this.__esDecorate) || function (ctor, descriptorIn, decorators, contextIn, initializers, extraInitializers) {
    function accept(f) { if (f !== void 0 && typeof f !== "function") throw new TypeError("Function expected"); return f; }
    var kind = contextIn.kind, key = kind === "getter" ? "get" : kind === "setter" ? "set" : "value";
    var target = !descriptorIn && ctor ? contextIn["static"] ? ctor : ctor.prototype : null;
    var descriptor = descriptorIn || (target ? Object.getOwnPropertyDescriptor(target, contextIn.name) : {});
    var _, done = false;
    for (var i = decorators.length - 1; i >= 0; i--) {
        var context = {};
        for (var p in contextIn) context[p] = p === "access" ? {} : contextIn[p];
        for (var p in contextIn.access) context.access[p] = contextIn.access[p];
        context.addInitializer = function (f) { if (done) throw new TypeError("Cannot add initializers after decoration has completed"); extraInitializers.push(accept(f || null)); };
        var result = (0, decorators[i])(kind === "accessor" ? { get: descriptor.get, set: descriptor.set } : descriptor[key], context);
        if (kind === "accessor") {
            if (result === void 0) continue;
            if (result === null || typeof result !== "object") throw new TypeError("Object expected");
            if (_ = accept(result.get)) descriptor.get = _;
            if (_ = accept(result.set)) descriptor.set = _;
            if (_ = accept(result.init)) initializers.unshift(_);
        }
        else if (_ = accept(result)) {
            if (kind === "field") initializers.unshift(_);
            else descriptor[key] = _;
        }
    }
    if (target) Object.defineProperty(target, contextIn.name, descriptor);
    done = true;
};
var __addDisposableResource = (this && this.__addDisposableResource) || function (env, value, async) {
    if (value !== null && value !== void 0) {
        if (typeof value !== "object" && typeof value !== "function") throw new TypeError("Object expected.");
        var dispose, inner;
        if (async) {
            if (!Symbol.asyncDispose) throw new TypeError("Symbol.asyncDispose is not defined.");
            dispose = value[Symbol.asyncDispose];
        }
        if (dispose === void 0) {
            if (!Symbol.dispose) throw new TypeError("Symbol.dispose is not defined.");
            dispose = value[Symbol.dispose];
            if (async) inner = dispose;
        }
        if (typeof dispose !== "function") throw new TypeError("Object not disposable.");
        if (inner) dispose = function() { try { inner.call(this); } catch (e) { return Promise.reject(e); } };
        env.stack.push({ value: value, dispose: dispose, async: async });
    }
    else if (async) {
        env.stack.push({ async: true });
    }
    return value;
};
var __disposeResources = (this && this.__disposeResources) || (function (SuppressedError) {
    return function (env) {
        function fail(e) {
            env.error = env.hasError ? new SuppressedError(e, env.error, "An error was suppressed during disposal.") : e;
            env.hasError = true;
        }
        var r, s = 0;
        function next() {
            while (r = env.stack.pop()) {
                try {
                    if (!r.async && s === 1) return s = 0, env.stack.push(r), Promise.resolve().then(next);
                    if (r.dispose) {
                        var result = r.dispose.call(r.value);
                        if (r.async) return s |= 2, Promise.resolve(result).then(next, function(e) { fail(e); return next(); });
                    }
                    else s |= 1;
                }
                catch (e) {
                    fail(e);
                }
            }
            if (s === 1) return env.hasError ? Promise.reject(env.error) : Promise.resolve();
            if (env.hasError) throw env.error;
        }
        return next();
    };
})(typeof SuppressedError === "function" ? SuppressedError : function (error, suppressed, message) {
    var e = new Error(message);
    return e.name = "SuppressedError", e.error = error, e.suppressed = suppressed, e;
});
import { randomUUID } from 'node:crypto';
import { brandString } from '@deepseek-ai/dsh-brand';
import { SessionSeq } from '@deepseek-ai/dsh-session';
import { Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
/** Host-Remote für das Verschieben von Sessions zwischen Arbeitsbereichen. */
let AugmentaresSessionMoveRemote = (() => {
    let _classSuper = TypertRemoteService;
    let _instanceExtraInitializers = [];
    let _move_decorators;
    return class AugmentaresSessionMoveRemote extends _classSuper {
        static {
            const _metadata = typeof Symbol === "function" && Symbol.metadata ? Object.create(_classSuper[Symbol.metadata] ?? null) : void 0;
            _move_decorators = [Remote];
            __esDecorate(this, null, _move_decorators, { kind: "method", name: "move", static: false, private: false, access: { has: obj => "move" in obj, get: obj => obj.move }, metadata: _metadata }, null, _instanceExtraInitializers);
            if (_metadata) Object.defineProperty(this, Symbol.metadata, { enumerable: true, configurable: true, writable: true, value: _metadata });
        }
        static inject = ['agents', 'agentDefaultModel', 'sessionQuery', 'workspaceRegistry'];
        constructor(ctx) {
            super(ctx, 'augmentaresSessionMove');
            __runInitializers(this, _instanceExtraInitializers);
        }
        /**
         * Kopiert die Session in den Ziel-Arbeitsbereich (Fork mit cwd-Override),
         * hängt sie dort an und archiviert die Quelle.
         */
        async move(sessionId, workspaceId, signal) {
            const env_1 = { stack: [], error: void 0, hasError: false };
            try {
                signal.throwIfAborted();
                const host = this.ctx;
                const target = host.workspaceRegistry.get(workspaceId);
                if (target === undefined) {
                    throw new RemoteError('workspace/not-found', `workspace "${workspaceId}" not found`, { workspaceId });
                }
                if (target.sessionIds.includes(sessionId)) {
                    throw new RemoteError('gateway/bad-request', `session "${sessionId}" is already in workspace "${workspaceId}"`, {});
                }
                let observed;
                try {
                    observed = await host.sessionQuery.observeSession(sessionId);
                }
                catch (error) {
                    throw new RemoteError('session/not-found', `session "${sessionId}" not found`, { sessionId }, { cause: error });
                }
                const source = __addDisposableResource(env_1, observed, false);
                const boundary = latestCompletedPrefixBoundary(observed.events);
                if (boundary === undefined || observed.events[boundary]?.seq !== boundary) {
                    throw new RemoteError('gateway/internal', `session "${sessionId}" has no completed turn to copy from`, {});
                }
                const composition = await host.agents.composeAgent(host.agents.presetForObservation(observed));
                const childId = brandString(`session-${randomUUID()}`);
                const { provider, model } = host.agentDefaultModel.currentSelection();
                let child;
                try {
                    child = await observed.data.fork(childId, {
                        at: SessionSeq(boundary),
                        meta: {
                            cwd: target.path,
                            parentSession: sessionId,
                            ...(composition.agentPreset === undefined ? {} : { agentPreset: composition.agentPreset }),
                        },
                    });
                    await host.agents.createFromData(child, {
                        mode: 'create',
                        agentOptions: { provider, model },
                        setup: composition.setup,
                    });
                }
                catch (error) {
                    throw new RemoteError('gateway/internal', `failed to copy session "${sessionId}" into workspace "${workspaceId}": ${String(error)}`, { cause: error });
                }
                try {
                    await target.attachSession(childId);
                }
                catch (error) {
                    throw new RemoteError('gateway/internal', `copy "${childId}" could not attach to workspace "${workspaceId}": ${String(error)}`, { cause: error });
                }
                // Quelle archivieren — erst nach erfolgreichem Attach, damit nichts verloren geht.
                await host.workspaceRegistry.archiveSession(sessionId, { stopActivity: true });
                return { sessionId: childId, sourceSessionId: sessionId, workspaceId };
            }
            catch (e_1) {
                env_1.error = e_1;
                env_1.hasError = true;
            }
            finally {
                __disposeResources(env_1);
            }
        }
    };
})();
export { AugmentaresSessionMoveRemote };
function latestCompletedPrefixBoundary(events) {
    let lastTurnEnd;
    for (const event of events)
        if (event.type === 'turn/end')
            lastTurnEnd = event;
    if (lastTurnEnd === undefined)
        return undefined;
    let boundary = lastTurnEnd.seq;
    for (const next of events.slice(boundary + 1)) {
        if (next.type === 'turn/start' || next.type === 'user/message')
            break;
    }
    return boundary;
}
export default AugmentaresSessionMoveRemote;
//# sourceMappingURL=remote.js.map