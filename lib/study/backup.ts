// One-file backup of all Beginora data, and restore on this or a new phone.
// The file is a zip: the database (a consistent copy made with VACUUM INTO)
// plus the note pictures, kept course files and knowledge files. Downloaded
// models are left out; they are large and can be downloaded again.

import * as FileSystem from "expo-file-system/legacy";
import * as DocumentPicker from "expo-document-picker";
import * as Sharing from "expo-sharing";
import * as Updates from "expo-updates";
import JSZip from "jszip";
import { closeDatabase, DATABASE_PATH, getDatabase, MIGRATIONS } from "../storage/database";

const DB_ENTRY = "beginora.db";
export const BACKUP_DIRS = ["study-images/", "study-files/", "knowledge/"];
const SQLITE_MAGIC = "SQLite format 3\u0000";

// The schema version stored in a SQLite file's header (bytes 60–63, big-endian).
export function headerUserVersion(bytes: Uint8Array): number | null {
  if (bytes.length < 100) return null;
  if (String.fromCharCode(...bytes.slice(0, 16)) !== SQLITE_MAGIC) return null;
  return ((bytes[60] << 24) | (bytes[61] << 16) | (bytes[62] << 8) | bytes[63]) >>> 0;
}

const plainPath = (uri: string) => decodeURI(uri.replace(/^file:\/\//, ""));

async function listFiles(dir: string): Promise<string[]> {
  const info = await FileSystem.getInfoAsync(dir);
  if (!info.exists) return [];
  return (await FileSystem.readDirectoryAsync(dir)).filter((n) => !n.startsWith("."));
}

// shortcut: files go through memory as base64, fine for lecture files of a few
// MB each; stream them if backups of hundreds of MB fail on low-RAM phones.
export async function backupStudy(): Promise<string> {
  const tmp = `${FileSystem.cacheDirectory}backup-${Date.now()}.db`;
  const d = await getDatabase();
  await d.execAsync(`VACUUM INTO '${plainPath(tmp).replace(/'/g, "''")}'`);
  const zip = new JSZip();
  zip.file(DB_ENTRY, await FileSystem.readAsStringAsync(tmp, { encoding: "base64" }), { base64: true });
  await FileSystem.deleteAsync(tmp, { idempotent: true });
  let files = 0;
  for (const dir of BACKUP_DIRS) {
    for (const name of await listFiles(`${FileSystem.documentDirectory}${dir}`)) {
      const uri = `${FileSystem.documentDirectory}${dir}${name}`;
      if ((await FileSystem.getInfoAsync(uri)).isDirectory) continue;
      zip.file(`${dir}${name}`, await FileSystem.readAsStringAsync(uri, { encoding: "base64" }), { base64: true });
      files++;
    }
  }
  const out = `${FileSystem.cacheDirectory}Beginora-backup-${new Date().toISOString().slice(0, 10)}.zip`;
  await FileSystem.writeAsStringAsync(out, await zip.generateAsync({ type: "base64" }), { encoding: "base64" });
  if (!(await Sharing.isAvailableAsync())) return `Backup saved in the app cache, but this phone cannot share files.`;
  await Sharing.shareAsync(out, { mimeType: "application/zip", dialogTitle: "Save your Beginora backup" });
  return `Backup made: database and ${files} files.`;
}

export async function restoreStudy(): Promise<string> {
  const r = await DocumentPicker.getDocumentAsync({ type: ["application/zip", "*/*"], copyToCacheDirectory: true });
  if (r.canceled || !r.assets?.[0]) return "";
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(await FileSystem.readAsStringAsync(r.assets[0].uri, { encoding: "base64" }), { base64: true });
  } catch {
    throw new Error("That file is not a Beginora backup.");
  }
  const dbEntry = zip.file(DB_ENTRY);
  if (!dbEntry) throw new Error("That file is not a Beginora backup.");
  const dbBytes = await dbEntry.async("uint8array");
  const version = headerUserVersion(dbBytes);
  if (version === null) throw new Error("The backup's database is damaged.");
  const latest = Math.max(...MIGRATIONS.map((m) => m.version));
  if (version > latest) throw new Error("This backup is from a newer Beginora. Update the app, then restore.");

  // Keep the current data until the new copy is fully in place.
  await closeDatabase();
  const safety = `${DATABASE_PATH}.before-restore`;
  await FileSystem.deleteAsync(safety, { idempotent: true });
  if ((await FileSystem.getInfoAsync(DATABASE_PATH)).exists) await FileSystem.copyAsync({ from: DATABASE_PATH, to: safety });
  try {
    await FileSystem.writeAsStringAsync(DATABASE_PATH, await dbEntry.async("base64"), { encoding: "base64" });
    await FileSystem.deleteAsync(`${DATABASE_PATH}-wal`, { idempotent: true });
    await FileSystem.deleteAsync(`${DATABASE_PATH}-shm`, { idempotent: true });
  } catch (e) {
    if ((await FileSystem.getInfoAsync(safety)).exists) await FileSystem.copyAsync({ from: safety, to: DATABASE_PATH });
    throw e;
  }
  for (const dir of BACKUP_DIRS) {
    await FileSystem.makeDirectoryAsync(`${FileSystem.documentDirectory}${dir}`, { intermediates: true }).catch(() => {});
  }
  for (const [path, entry] of Object.entries(zip.files)) {
    if (entry.dir || path === DB_ENTRY) continue;
    // Only the known folders, and no path tricks.
    if (!BACKUP_DIRS.some((d) => path.startsWith(d)) || path.includes("..") || path.slice(path.indexOf("/") + 1).includes("/")) continue;
    await FileSystem.writeAsStringAsync(`${FileSystem.documentDirectory}${path}`, await entry.async("base64"), { encoding: "base64" });
  }
  // Fresh start so every screen and store reads the restored data; older
  // backups are brought up to date by the migrations on open.
  await Updates.reloadAsync().catch(() => {});
  return "Restored. Close and reopen Beginora to see your data.";
}
