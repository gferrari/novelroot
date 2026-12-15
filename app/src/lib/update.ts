import { APP_VERSION, UPDATE_MANIFEST_URL } from "./appInfo";
import { invokeCommand } from "./tauriInvoke";

/** What `latest.json` on the update server says about the newest build. */
export type UpdateManifest = {
  version: string;
  /** HTTPS URL of the new novelroot.exe (must send CORS headers). */
  url: string;
  /** Hex SHA-256 of the exe; verified before installing when present. */
  sha256?: string;
  notes?: string;
  size?: number;
};

export type UpdateCheck = {
  current: string;
  latest: UpdateManifest | null;
  available: boolean;
};

export type UpdateProgress = {
  received: number;
  total: number | null;
};

function manifestUrl(): string {
  const override =
    typeof localStorage === "undefined" ? null : localStorage.getItem("novelroot.update.url");
  return override?.trim() || UPDATE_MANIFEST_URL;
}

/**
 * Compares two versions like `0.1.0-alpha.2`. A prerelease is older than its
 * release, and the trailing number breaks ties between prereleases.
 */
export function compareVersions(a: string, b: string): number {
  const parse = (value: string) => {
    const clean = value.trim().replace(/^v/i, "");
    const [main, ...rest] = clean.split("-");
    const numbers = main.split(".").map((part) => Number(part) || 0);
    const prerelease = rest.join("-");
    const preNumber = Number((prerelease.match(/(\d+)$/) ?? [])[1] ?? 0);
    return { numbers, pre: prerelease ? 1 : 0, preNumber };
  };
  const left = parse(a);
  const right = parse(b);
  for (let index = 0; index < Math.max(left.numbers.length, right.numbers.length); index += 1) {
    const difference = (left.numbers[index] ?? 0) - (right.numbers[index] ?? 0);
    if (difference !== 0) return difference;
  }
  if (left.pre !== right.pre) return left.pre === 1 ? -1 : 1;
  return left.preNumber - right.preNumber;
}

export function isNewerVersion(latest: string, current: string): boolean {
  return compareVersions(latest, current) > 0;
}

/** Fetches the manifest and decides whether this build is behind it. */
export async function checkForUpdate(): Promise<UpdateCheck> {
  const response = await fetch(manifestUrl(), { cache: "no-store" });
  // No manifest yet is the normal state of a fresh install, not an error.
  if (response.status === 404) {
    return { current: APP_VERSION, latest: null, available: false };
  }
  if (!response.ok) {
    throw new Error(`No se pudo consultar la actualización (${response.status}).`);
  }
  const data = (await response.json()) as Partial<UpdateManifest>;
  if (typeof data.version !== "string" || typeof data.url !== "string") {
    throw new Error("El archivo de actualización no es válido.");
  }
  const latest: UpdateManifest = {
    version: data.version,
    url: data.url,
    sha256: typeof data.sha256 === "string" ? data.sha256 : undefined,
    notes: typeof data.notes === "string" ? data.notes : undefined,
    size: typeof data.size === "number" ? data.size : undefined,
  };
  return { current: APP_VERSION, latest, available: isNewerVersion(latest.version, APP_VERSION) };
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes.slice().buffer);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Downloads the new exe and verifies it. Returns it as base64 for the native
 * installer, which swaps the running executable and restarts the app.
 */
export async function downloadUpdate(
  manifest: UpdateManifest,
  onProgress?: (progress: UpdateProgress) => void,
): Promise<string> {
  const response = await fetch(manifest.url, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`No se pudo bajar la actualización (${response.status}).`);
  }
  const total = Number(response.headers.get("content-length")) || manifest.size || null;
  const reader = response.body?.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      chunks.push(value);
      received += value.length;
      onProgress?.({ received, total });
    }
  } else {
    const buffer = new Uint8Array(await response.arrayBuffer());
    chunks.push(buffer);
    received = buffer.length;
    onProgress?.({ received, total });
  }
  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  if (manifest.sha256 && (await sha256Hex(bytes)) !== manifest.sha256.toLowerCase()) {
    throw new Error("La actualización descargada no coincide con la firma esperada.");
  }
  return toBase64(bytes);
}

/** Swaps the exe on disk and restarts; the app exits when this returns. */
export async function installUpdate(dataBase64: string): Promise<void> {
  await invokeCommand<void>("install_update", { dataBase64 });
}
