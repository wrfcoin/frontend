// A published release record alone does not authorize the site to offer it.
// Clearance requires a separate review of a specific installer and build.
// Preview 14, as published in wrfcoin/core4 with its own SHA256SUMS.
const approval = {
  sha256: 'abd3f1bd4b9059c9144304053d5758182016f646b8fca8ab5fd630d0af7bc358',
  commit: '788d5b05ab184b308893d7dda5541b46990fdc8d',
  url: 'https://github.com/wrfcoin/core4/releases/download/v888-windows-preview-14/wrfcoin-node-0.14.0-g788d5b05-windows-x86_64-setup.exe',
};

export function windowsReleaseCleared(artifact) {
  return Boolean(approval && artifact?.published &&
    artifact.sha256 === approval.sha256 &&
    artifact.commit === approval.commit &&
    artifact.url === approval.url);
}
