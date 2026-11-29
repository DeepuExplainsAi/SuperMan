import { Suspense } from "react";
import { connection } from "next/server";
import Link from "next/link";
import { brand } from "@/config/brand";
import { isLocalMode } from "@/lib/local/paths";
import { repository, version } from "../../../../package.json";

const RELEASES = `${repository.url.replace(/\.git$/, "")}/releases`;

const INSTALLERS = [
  { os: "Windows 10/11", arch: "x64, ARM64, x86", files: "Setup .exe (NSIS), .msi, portable .exe" },
  { os: "macOS 12+", arch: "Universal (Intel + Apple Silicon)", files: ".dmg, .pkg, .zip" },
  { os: "Linux", arch: "x64, ARM64", files: ".AppImage, .deb, .rpm" },
];

export default function DownloadPage() {
  return <Suspense fallback={<main className="p-12">Loading desktop status…</main>}><DownloadStatus /></Suspense>;
}

async function DownloadStatus() {
  await connection();
  return <main className="mx-auto max-w-3xl space-y-7 px-6 py-20">
    <h1 className="font-serif text-4xl">{brand.name} on your computer</h1>
    <p>{isLocalMode() ? `The local workspace is running on this computer (version ${version}).` : "Install the desktop application to run your workspace locally."}</p>
    <Link href="/app" className="inline-block rounded-lg border px-5 py-3">Open workspace</Link>
    <h2 className="text-2xl">Installers</h2>
    <table className="w-full border-collapse text-left text-[15px]">
      <thead><tr className="border-b"><th className="py-2 pr-4">System</th><th className="pr-4">Architecture</th><th>Files</th></tr></thead>
      <tbody>{INSTALLERS.map((i) => <tr key={i.os} className="border-b"><td className="py-2 pr-4">{i.os}</td><td className="pr-4">{i.arch}</td><td>{i.files}</td></tr>)}</tbody>
    </table>
    <p>
      Download from the <a className="underline" href={`${RELEASES}/latest`} target="_blank" rel="noreferrer">latest GitHub Release</a>.
      Every release lists a <a className="underline" href={`${RELEASES}/latest/download/SHA256SUMS`} target="_blank" rel="noreferrer">SHA256SUMS</a> file;
      compare it with <code>sha256sum</code> (Linux/macOS: <code>shasum -a 256</code>, Windows: <code>Get-FileHash</code>) before installing.
    </p>
    <p>Builds are not signed with a paid certificate unless the release notes say so. Windows may show SmartScreen (More info, Run anyway); on macOS open the app with right-click, Open the first time.</p>
    <p>Closing the desktop window keeps the agent and schedules running in the system tray. Choose “Quit Completely” to stop background services.</p>
  </main>;
}
