// Uploads each installer a second time under a name without the version, so
// the website can link to
//   https://github.com/<repo>/releases/latest/download/<fixed name>
// and the download starts directly, whatever the latest version is.
//
// Run by .github/workflows/release.yml after tauri-action. Needs:
//   GITHUB_TOKEN, GITHUB_REPOSITORY  (provided by Actions)
//   RELEASE_ID                       (tauri-action output releaseId)
//   ARTIFACTS                        (tauri-action output artifactPaths, a JSON array)

import { readFile } from "node:fs/promises";
import { basename } from "node:path";

const FIXED_NAMES = [
  [/-setup\.exe$/i, "VideoVault-windows-setup.exe"],
  [/\.msi$/i, "VideoVault-windows.msi"],
  [/_aarch64\.dmg$/i, "VideoVault-mac-apple-silicon.dmg"],
  [/_x64\.dmg$/i, "VideoVault-mac-intel.dmg"],
  [/\.AppImage$/i, "VideoVault-linux.AppImage"],
  [/\.deb$/i, "VideoVault-linux.deb"],
  [/\.rpm$/i, "VideoVault-linux.rpm"],
];

const { GITHUB_TOKEN, GITHUB_REPOSITORY, RELEASE_ID, ARTIFACTS } = process.env;
if (!GITHUB_TOKEN || !GITHUB_REPOSITORY || !RELEASE_ID || !ARTIFACTS) {
  console.error("Missing GITHUB_TOKEN, GITHUB_REPOSITORY, RELEASE_ID or ARTIFACTS.");
  process.exit(1);
}

const api = `https://api.github.com/repos/${GITHUB_REPOSITORY}/releases`;
const headers = {
  Authorization: `Bearer ${GITHUB_TOKEN}`,
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
};

const res = await fetch(`${api}/${RELEASE_ID}/assets?per_page=100`, { headers });
if (!res.ok) throw new Error(`Listing release assets failed: ${res.status} ${await res.text()}`);
const existing = await res.json();

let uploaded = 0;
for (const path of JSON.parse(ARTIFACTS)) {
  const match = FIXED_NAMES.find(([pattern]) => pattern.test(basename(path)));
  if (!match) continue;
  const name = match[1];

  // A re-run of the job replaces the copy from the previous run.
  const old = existing.find((asset) => asset.name === name);
  if (old) {
    const del = await fetch(`${api}/assets/${old.id}`, { method: "DELETE", headers });
    if (!del.ok) throw new Error(`Deleting old ${name} failed: ${del.status}`);
  }

  const body = await readFile(path);
  const up = await fetch(
    `https://uploads.github.com/repos/${GITHUB_REPOSITORY}/releases/${RELEASE_ID}/assets?name=${encodeURIComponent(name)}`,
    { method: "POST", headers: { ...headers, "Content-Type": "application/octet-stream" }, body },
  );
  if (!up.ok) throw new Error(`Uploading ${name} failed: ${up.status} ${await up.text()}`);
  console.log(`Uploaded ${basename(path)} as ${name}`);
  uploaded += 1;
}

console.log(`${uploaded} installer(s) uploaded under fixed names.`);
