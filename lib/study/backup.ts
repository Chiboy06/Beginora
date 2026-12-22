// One-file backup of all Beginora data, and restore on this or a new phone.
// The file is a zip: the database (a consistent copy made with VACUUM INTO)
// plus the note pictures, kept course files and knowledge files. Downloaded
// models are left out; they are large and can be downloaded again.

import * as FileSystem from "expo-file-system/legacy";
import * as DocumentPicker from "expo-document-picker";
import * as Sharing from "expo-sharing";
import * as Updates from "expo-updates";
import JSZip from "jszip";
import * as SQLite from "expo-sqlite";
import { closeDatabase, DATABASE_PATH, getDatabase, getTasks, MIGRATIONS, updateTaskReminderId } from "../storage/database";
import { exportPrefs, importPrefs, prefs } from "../store/prefs";
import { tx } from "../ui/tr";

const DB_ENTRY = "beginora.db";
const PREFS_ENTRY = "settings.json";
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
  zip.file(PREFS_ENTRY, JSON.stringify(exportPrefs()));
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

// A copied database can have a good header and damaged pages: open it and let
// SQLite check every page before it replaces anything.
async function checkDatabase(base64: string): Promise<void> {
  const name = "restore-check.db";
  const path = DATABASE_PATH.replace(/[^/]+$/, name);
  await FileSystem.writeAsStringAsync(path, base64, { encoding: "base64" });
  let ok = false;
  try {
    const d = await SQLite.openDatabaseAsync(name);
    try {
      ok = (await d.getFirstAsync<{ quick_check: string }>("PRAGMA quick_check"))?.quick_check === "ok";
    } finally {
      await d.closeAsync();
    }
  } catch {
    ok = false;
  }
  await FileSystem.deleteAsync(path, { idempotent: true });
  if (!ok) throw new Error(tx("The backup's database is damaged. Nothing was changed."));
}

type ModelRow = Record<string, string | number | null>;

// The model list describes files on this phone, so it is kept through a restore.
async function keepModels(rows: ModelRow[]): Promise<void> {
  const d = await getDatabase();
  await d.withTransactionAsync(async () => {
    await d.runAsync("DELETE FROM models");
    for (const r of rows) {
      const cols = Object.keys(r);
      await d.runAsync(`INSERT INTO models (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`, ...cols.map((c) => r[c]));
    }
  });
}

// Scheduled notifications do not travel in a backup: clear this phone's old
// ones and set the restored ones again.
async function resetReminders(): Promise<void> {
  const [N, { scheduleLocalReminder }, { setMoodCheckIn }, { setWeeklyCheckIn }, { refreshStudyAlerts }] = await Promise.all([
    import("expo-notifications"), import("../native/reminders"), import("../planner/mood-checkin"), import("../planner/weekly-checkin"), import("./alerts"),
  ]);
  await N.cancelAllScheduledNotificationsAsync();
  const now = Date.now();
  const log = prefs.reminderLog;
  prefs.reminderLog = [];
  const taskReminders = new Set<string>();
  for (const t of await getTasks()) {
    if (!t.reminderId) continue;
    taskReminders.add(t.reminderId);
    const at = t.dueAt ?? log.find((r) => r.id === t.reminderId)?.at ?? 0;
    const r = at > now && t.status !== "done" ? await scheduleLocalReminder(t.title, new Date(at).toISOString(), null, { kind: "task", taskId: t.id }) : null;
    await updateTaskReminderId(t.id, r?.identifier ?? null);
  }
  for (const r of log) {
    if (!r.cancelled && r.at > now && !taskReminders.has(r.id)) await scheduleLocalReminder(r.text, new Date(r.at).toISOString());
  }
  const mood = prefs.moodCheckIn;
  if (mood.enabled) await setMoodCheckIn(true, mood.hour, mood.minute);
  const week = prefs.weeklyCheckIn;
  if (week.enabled) await setWeeklyCheckIn(true, week.hour, week.weekday);
  await refreshStudyAlerts();
}

export async function restoreStudy(): Promise<string> {
  const r = await DocumentPicker.getDocumentAsync({ type: ["application/zip", "*/*"], copyToCacheDirectory: true });
  if (r.canceled || !r.assets?.[0]) return "";
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(await FileSystem.readAsStringAsync(r.assets[0].uri, { encoding: "base64" }), { base64: true });
  } catch {
    throw new Error(tx("That file is not a Beginora backup."));
  }
  const dbEntry = zip.file(DB_ENTRY);
  if (!dbEntry) throw new Error(tx("That file is not a Beginora backup."));
  const dbBytes = await dbEntry.async("uint8array");
  const version = headerUserVersion(dbBytes);
  if (version === null) throw new Error(tx("The backup's database is damaged."));
  const latest = Math.max(...MIGRATIONS.map((m) => m.version));
  if (version > latest) throw new Error(tx("This backup is from a newer Beginora. Update the app, then restore."));

  const dbText = await dbEntry.async("base64");
  await checkDatabase(dbText);
  const models = await (await getDatabase()).getAllAsync<ModelRow>("SELECT * FROM models");

  // Keep the current data until the new copy is fully in place.
  await closeDatabase();
  const safety = `${DATABASE_PATH}.before-restore`;
  await FileSystem.deleteAsync(safety, { idempotent: true });
  if ((await FileSystem.getInfoAsync(DATABASE_PATH)).exists) await FileSystem.copyAsync({ from: DATABASE_PATH, to: safety });
  try {
    await FileSystem.writeAsStringAsync(DATABASE_PATH, dbText, { encoding: "base64" });
    await FileSystem.deleteAsync(`${DATABASE_PATH}-wal`, { idempotent: true });
    await FileSystem.deleteAsync(`${DATABASE_PATH}-shm`, { idempotent: true });
    await keepModels(models); // also opens it and runs any migrations
  } catch (e) {
    await closeDatabase().catch(() => {});
    if ((await FileSystem.getInfoAsync(safety)).exists) await FileSystem.copyAsync({ from: safety, to: DATABASE_PATH });
    throw e;
  }
  for (const dir of BACKUP_DIRS) {
    await FileSystem.makeDirectoryAsync(`${FileSystem.documentDirectory}${dir}`, { intermediates: true }).catch(() => {});
  }
  for (const [path, entry] of Object.entries(zip.files)) {
    if (entry.dir || path === DB_ENTRY || path === PREFS_ENTRY) continue;
    // Only the known folders, and no path tricks.
    if (!BACKUP_DIRS.some((d) => path.startsWith(d)) || path.includes("..") || path.slice(path.indexOf("/") + 1).includes("/")) continue;
    await FileSystem.writeAsStringAsync(`${FileSystem.documentDirectory}${path}`, await entry.async("base64"), { encoding: "base64" });
  }
  try {
    importPrefs(JSON.parse((await zip.file(PREFS_ENTRY)?.async("string")) ?? "null"));
  } catch {
    // Older backups have no settings file; the data itself is restored.
  }
  // The calendar links belong to the phone that made the backup.
  prefs.studyCalendarId = null;
  await resetReminders().catch((e) => console.warn("Reminders not reset after restore:", e));
  // Fresh start so every screen and store reads the restored data; older
  // backups are brought up to date by the migrations on open.
  await Updates.reloadAsync().catch(() => {});
  return "Restored. Close and reopen Beginora to see your data.";
}
