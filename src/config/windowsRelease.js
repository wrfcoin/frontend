// A published release record alone does not authorize the site to offer it.
// Clearance requires a separate review of a specific installer and build.
const approval = null;

export function windowsReleaseCleared(artifact) {
  return Boolean(approval && artifact?.published &&
    artifact.sha256 === approval.sha256 &&
    artifact.commit === approval.commit &&
    artifact.url === approval.url);
}
