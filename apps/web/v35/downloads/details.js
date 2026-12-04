// Extracted from downloads.js (createDownloadsUI) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.

export function createDownloadsDetails($ctx) {

  const dateText = (ms) => new Date(ms).toLocaleString('ar', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

  return { dateText };
}
