// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// @augmentares/reflection — End-of-Session-Reflexion (Struktur + Hook-Layer-Substrat).
//
// Verdichtet ein Transkript zu Memory-Einträgen und schreibt sie in die Roots +
// regeneriert den Index. Die Extraktion ist ausatable: der Marker-Extraktor ist ein
// deterministischer Stopgap; der LLM-Extraktor (nächster Schritt) implementiert dasselbe
// Extractor-Interface. Das Substrat ist dsh-agnostisch; die dsh-Hook-Verdrahtung
// (Session-End-Trigger) sitzt im dsh-Adapter-Layer.

export * from './types.js';
export { createMarkerExtractor } from './extract.js';
export { reflect } from './reflect.js';