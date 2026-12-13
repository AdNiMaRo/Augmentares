// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// @augmentares/prompts — Prompt-Bibliothek (Phase 3): benannte Prompts mit
// stabiler ID, Revisionen und [Variable]-Templates (Augmentor-Muster, z. B.
// `[clipboard]`). File-first wie das Memory-Substrat (ein Prompt = eine `*.md`).

export * from './types.js';
export { parsePromptFile, PromptParseError, type PromptParseResult } from './parse.js';
export {
  listPrompts,
  getPrompt,
  createPrompt,
  revisePrompt,
  renderPrompt,
  type ListPromptsResult,
  type CreatePromptInput,
} from './library.js';