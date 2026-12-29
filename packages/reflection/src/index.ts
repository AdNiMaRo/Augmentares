// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// @augmentares/reflection — End-of-Session-Reflexion (Struktur + Hook-Layer-Substrat).
//
// Verdichtet ein Transkript zu Memory-Einträgen und schreibt sie in die Roots +
// regeneriert den Index. Die Extraktion ist austauschbar (Extractor-Interface):
// createMarkerExtractor (deterministischer Stopgap) und createLlmExtractor (LLM-Call
// über OpenAI-kompatiblen Endpoint, trennt Fakten/Erfahrungen). Das Substrat ist
// dsh-agnostisch; die dsh-Hook-Verdrahtung (Session-/Turn-End-Trigger) sitzt im
// dsh-Adapter-Layer.

export * from './types.js';
export { createMarkerExtractor } from './extract.js';
export { createLlmExtractor, parseLlmEntries, clipTranscript, type LlmExtractorOptions } from './llm-extract.js';
export { reflect } from './reflect.js';