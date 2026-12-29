// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// @augmentares/memory — 2×2-Gedächtnis-Schicht (file-first, globale/User/Projekt-Scopes).
//
// Substrat (plattform-agnostisch, kein dsh-Import): Schema, Root-Auflösung,
// Frontmatter-Parser, Scan, abgeleiteter Index, Layer-1-Suche. Die dsh-Integration
// (Memory-Provider + `search_memory`-Tool) baut auf diesem Substrat auf.

export * from './types.js';
export * from './roots.js';
export { parseMemoryFile, MemoryParseError, type ParseResult } from './parse.js';
export { serializeEntry, writeEntry } from './serialize.js';
export { scanRoots, type ScanOptions, type ScanResult } from './scan.js';
export { MemoryScanCache, scanCacheFor, invalidateScanCaches, clearScanCaches, type ScanCacheOptions, type CachedScanResult } from './cache.js';
export { writeTextAtomic, Mutex, fileLocks } from './atomic.js';
export { buildIndex, toIndexEntry, writeIndex } from './build-index.js';
export { searchEntries, type SearchOptions } from './search.js';
export { findPromotionCandidates } from './promotion.js';