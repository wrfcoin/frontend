// Keep the example out of the weekly activity bundle. Load only on explicit request.
export async function loadExample() {
  const { default: report } = await import('./report-v1.json', { with: { type: 'json' } });
  return report;
}
