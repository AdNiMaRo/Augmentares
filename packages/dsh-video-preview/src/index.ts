// SPDX-License-Identifier: LicenseRef-Augmentares-MIT-Resale-1.0
// Host-Hälfte des Video-Vorschaus: bewusst leer. Die Format-Registry
// (`documentPreviews`) und die Dokument-Vorschau leben in
// @deepseek-ai/dsh-client-ui-sidebar-documentpreview; diese Hälfte meldet
// nur den Client-Plugin-Marker (`dsh.client` in package.json) und die
// Body-Registrierung passiert ausschließlich in der Browser-Hälfte
// (src/client.js).

export function apply(): void {}