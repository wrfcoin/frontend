// A published release record alone does not authorize the site to offer it.
// Clearance requires a separate review of a specific installer and build.
// Preview 12, as published in wrfcoin/core4 with its own SHA256SUMS.
const approval = {
  sha256: '1957c0622a273be5794aca702c2a1e20eacc3686b9d3c541b60a820835b919c2',
  commit: 'f1fc7adb72d0a63e0b96151e3275344cd3cbf1bf',
  url: 'https://github.com/wrfcoin/core4/releases/download/v888-windows-preview-12/wrfcoin-node-0.12.0-gf1fc7adb-windows-x86_64-setup.exe',
};

export function windowsReleaseCleared(artifact) {
  return Boolean(approval && artifact?.published &&
    artifact.sha256 === approval.sha256 &&
    artifact.commit === approval.commit &&
    artifact.url === approval.url);
}
