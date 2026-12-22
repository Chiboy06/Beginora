// SQLite storage layer using expo-sqlite.
// Manages messages, conversations, memories, tasks, and config for Beginora.

import * as SQLite from "expo-sqlite";
import * as FileSystem from "expo-file-system/legacy";
import type { Message } from "../orchestrator/types";

export interface Conversation {
  id: string;
  title: string | null;
  messageCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface Memory {
  id: string;
  category: "preference" | "fact" | "routine" | "contact_note" | "topic_interest";
  content: string;
  sourceMessageId: string | null;
  confidence: number;
  accessCount: number;
  createdAt: number;
  lastAccessed: number;
}

export interface KnowledgeFile {
  id: string;
  filename: string;
  fileSize: number;
  createdAt: number;
}

export interface DocumentRecord {
  id: string;
  filename: string;
  mime: string | null;
  sizeBytes: number;
  chunkCount: number;
  createdAt: number;
  // File name of the embedding model used at indexing; null for documents
  // indexed before 0.2.20.
  embedModel: string | null;
  courseId: string | null; // Study course this file belongs to
  fileUri: string | null; // kept original (Study course files only)
  state?: "waiting" | "reading" | "paused" | "failed" | "ready";
  pagesDone?: number;
  pagesTotal?: number;
  topics?: string[]; // titles found while reading
  hash?: string | null; // MD5, to notice the same file added twice
  error?: string | null; // why it failed, in words for the user
}

// A chunk with its embedding, as needed by the brute-force cosine retriever.
export interface StoredChunk {
  id: string;
  documentId: string;
  ordinal: number;
  text: string;
  page: number | null; // PDF page or slide, 1-based; null for one-page files
  embedding: Float32Array;
  embedModel: string | null;
}

let db: SQLite.SQLiteDatabase | null = null;
let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

// --- Schema migrations ---
// The baseline tables above use CREATE TABLE IF NOT EXISTS (safe for fresh and
// existing installs). Any change to an EXISTING table (e.g. ADD COLUMN) must go
// through a numbered migration here so upgraded installs converge deterministically
// instead of silently missing columns. Bump SCHEMA_VERSION and append to MIGRATIONS.
// Exported for the migration-chain regression test (migrations.test.ts).
export const MIGRATIONS: { version: number; sql: string }[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE IF NOT EXISTS models (
        id TEXT PRIMARY KEY,
        display_name TEXT NOT NULL,
        hf_repo TEXT,
        hf_file TEXT,
        file_path TEXT NOT NULL,
        quant TEXT,
        size_bytes INTEGER DEFAULT 0,
        min_ram_mb INTEGER,
        chat_template TEXT,
        context_size INTEGER DEFAULT 4096,
        role TEXT NOT NULL DEFAULT 'primary' CHECK(role IN ('primary','router','embedding')),
        state TEXT NOT NULL DEFAULT 'ready'
          CHECK(state IN ('idle','checking','downloading','paused','verifying','ready','error','canceled')),
        resume_token TEXT,
        sha256 TEXT,
        is_active INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_models_active ON models(is_active DESC);
    `,
  },
  {
    // Fase 3 (RAG): imported documents and their embedded chunks. Embeddings are
    // stored as raw float32 bytes in a BLOB; retrieval is a brute-force cosine
    // scan in TypeScript (no sqlite-vec — Expo's SQLite can't load extensions).
    version: 2,
    sql: `
      CREATE TABLE IF NOT EXISTS documents (
        id TEXT PRIMARY KEY,
        filename TEXT NOT NULL,
        mime TEXT,
        size_bytes INTEGER DEFAULT 0,
        chunk_count INTEGER DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS chunks (
        id TEXT PRIMARY KEY,
        document_id TEXT NOT NULL,
        ordinal INTEGER NOT NULL,
        text TEXT NOT NULL,
        token_count INTEGER DEFAULT 0,
        embedding BLOB,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_chunks_document ON chunks(document_id);
    `,
  },
  {
    // Beginora core: tasks with AI-generated first actions.
    version: 3,
    sql: `
      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        first_action TEXT,
        status TEXT NOT NULL DEFAULT 'pending'
          CHECK(status IN ('pending','active','done','snoozed')),
        priority INTEGER DEFAULT 0,
        due_at INTEGER,
        completed_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status, created_at DESC);
    `,
  },
  {
    // MCP: per-client bearer tokens for the local MCP server.
    version: 4,
    sql: `
      CREATE TABLE IF NOT EXISTS mcp_clients (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        token TEXT NOT NULL UNIQUE,
        created_at INTEGER NOT NULL,
        last_seen INTEGER
      );
    `,
  },
  {
    // Task-start prototype: persist validated follow-up steps, one local reminder,
    // and an auditable local-only outcome trail.
    version: 5,
    sql: `
      ALTER TABLE tasks ADD COLUMN steps TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE tasks ADD COLUMN reminder_id TEXT;

      CREATE TABLE IF NOT EXISTS task_outcomes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        outcome TEXT NOT NULL CHECK(outcome IN ('started','completed','snoozed','wrong_moment','stopped','retried')),
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_task_outcomes_task ON task_outcomes(task_id, created_at DESC);
    `,
  },
  {
    // Planner, mood journal and routines: task notes and repeat, daily mood and
    // journal entries, and the user's saved routines.
    version: 6,
    sql: `
      ALTER TABLE tasks ADD COLUMN notes TEXT;
      ALTER TABLE tasks ADD COLUMN repeat TEXT NOT NULL DEFAULT 'never';

      CREATE TABLE IF NOT EXISTS journal_entries (
        id TEXT PRIMARY KEY,
        mood TEXT,
        title TEXT,
        body TEXT,
        tags TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_journal_created ON journal_entries(created_at DESC);

      CREATE TABLE IF NOT EXISTS routines (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        emoji TEXT,
        steps TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL
      );
    `,
  },
  {
    // Weekly planning: each task can belong to a project from the user's goals.
    version: 7,
    sql: `
      ALTER TABLE tasks ADD COLUMN project TEXT;
    `,
  },
  {
    // Study mode: semesters and courses, the timetable and study blocks, day
    // types, notes, practice questions, the error log, logged sessions and
    // flashcards (with memory-palace places).
    // Lists and rules are JSON text; lib/study/db.ts reads and writes them.
    version: 8,
    sql: `
      CREATE TABLE IF NOT EXISTS semesters (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        starts_on TEXT,
        ends_on TEXT,
        archived INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS courses (
        id TEXT PRIMARY KEY,
        semester_id TEXT NOT NULL,
        code TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        credits REAL,
        mode TEXT NOT NULL DEFAULT 'in_person',
        location TEXT,
        colour TEXT NOT NULL,
        confidence INTEGER NOT NULL DEFAULT 3,
        topics TEXT NOT NULL DEFAULT '[]',
        exam_at INTEGER,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_courses_semester ON courses(semester_id);
      CREATE TABLE IF NOT EXISTS study_events (
        id TEXT PRIMARY KEY,
        course_id TEXT,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        rules TEXT NOT NULL,
        start_date TEXT NOT NULL,
        end_date TEXT,
        tz TEXT NOT NULL,
        alerts TEXT NOT NULL DEFAULT '[]',
        location TEXT,
        checklist TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_study_events_course ON study_events(course_id);
      CREATE TABLE IF NOT EXISTS day_types (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        blocks TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS study_days (
        key TEXT PRIMARY KEY,
        day_type_id TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS study_notes (
        id TEXT PRIMARY KEY,
        course_id TEXT NOT NULL,
        topic TEXT,
        title TEXT NOT NULL DEFAULT '',
        body TEXT NOT NULL DEFAULT '',
        kind TEXT NOT NULL DEFAULT 'note',
        images TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_study_notes_course ON study_notes(course_id, updated_at DESC);
      CREATE TABLE IF NOT EXISTS practice_items (
        id TEXT PRIMARY KEY,
        course_id TEXT NOT NULL,
        topic TEXT,
        question TEXT NOT NULL,
        solution TEXT,
        answer TEXT,
        source TEXT NOT NULL DEFAULT 'typed',
        mark TEXT,
        sure INTEGER,
        score REAL,
        out_of REAL,
        created_at INTEGER NOT NULL,
        marked_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_practice_course ON practice_items(course_id, created_at DESC);
      CREATE TABLE IF NOT EXISTS study_errors (
        id TEXT PRIMARY KEY,
        course_id TEXT NOT NULL,
        topic TEXT,
        text TEXT NOT NULL,
        practice_id TEXT,
        resolved INTEGER NOT NULL DEFAULT 0,
        reps INTEGER NOT NULL DEFAULT 0,
        ease REAL NOT NULL DEFAULT 2.5,
        interval_days REAL NOT NULL DEFAULT 0,
        due_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_study_errors_due ON study_errors(resolved, due_at);
      CREATE TABLE IF NOT EXISTS study_logs (
        id TEXT PRIMARY KEY,
        course_id TEXT,
        event_id TEXT,
        date TEXT NOT NULL,
        minutes INTEGER NOT NULL,
        note TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_study_logs_date ON study_logs(date);
      CREATE TABLE IF NOT EXISTS flashcards (
        id TEXT PRIMARY KEY,
        course_id TEXT NOT NULL,
        topic TEXT,
        front TEXT NOT NULL,
        back TEXT NOT NULL,
        place TEXT,
        picture TEXT,
        reps INTEGER NOT NULL DEFAULT 0,
        ease REAL NOT NULL DEFAULT 2.5,
        interval_days REAL NOT NULL DEFAULT 0,
        due_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_flashcards_due ON flashcards(course_id, due_at);
    `,
  },
  {
    // Embedding models: remember which model indexed each document, and move
    // already-downloaded embedding GGUFs (MiniLM, BGE, E5, GTE…) that were saved
    // as chat models back to the embedding role.
    version: 9,
    sql: `
      ALTER TABLE documents ADD COLUMN embed_model TEXT;
      UPDATE models SET role = 'embedding', is_active = 0
       WHERE role = 'primary'
         AND (lower(coalesce(hf_file, file_path)) LIKE '%embed%'
           OR lower(coalesce(hf_file, file_path)) LIKE '%minilm%'
           OR lower(coalesce(hf_file, file_path)) LIKE '%bge-%'
           OR lower(coalesce(hf_file, file_path)) LIKE '%e5-%'
           OR lower(coalesce(hf_file, file_path)) LIKE '%gte-%');
    `,
  },  {
    // Study v2: course materials (documents tied to a course, with the kept
    // file and page/slide numbers), cached summaries, course chats, quizzes
    // and the links to events Beginora wrote into the phone calendar.
    version: 10,
    sql: `
      ALTER TABLE documents ADD COLUMN course_id TEXT;
      ALTER TABLE documents ADD COLUMN file_uri TEXT;
      ALTER TABLE chunks ADD COLUMN page INTEGER;
      CREATE INDEX IF NOT EXISTS idx_documents_course ON documents(course_id);
      CREATE TABLE IF NOT EXISTS doc_summaries (
        document_id TEXT PRIMARY KEY,
        parts TEXT NOT NULL DEFAULT '[]',
        summary TEXT,
        topics TEXT NOT NULL DEFAULT '[]',
        state TEXT NOT NULL DEFAULT 'none',
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS course_summaries (
        course_id TEXT PRIMARY KEY,
        summary TEXT NOT NULL,
        topics TEXT NOT NULL DEFAULT '[]',
        sources TEXT NOT NULL DEFAULT '[]',
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS study_chats (
        id TEXT PRIMARY KEY,
        course_id TEXT NOT NULL,
        role TEXT NOT NULL,
        text TEXT NOT NULL,
        cites TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_study_chats_course ON study_chats(course_id, created_at);
      CREATE TABLE IF NOT EXISTS quizzes (
        id TEXT PRIMARY KEY,
        course_id TEXT NOT NULL,
        title TEXT NOT NULL,
        mode TEXT NOT NULL,
        time_limit_s INTEGER,
        score REAL,
        out_of REAL,
        started_at INTEGER,
        finished_at INTEGER,
        created_at INTEGER NOT NULL
      );
      ALTER TABLE practice_items ADD COLUMN quiz_id TEXT;
      ALTER TABLE practice_items ADD COLUMN kind TEXT NOT NULL DEFAULT 'short';
      ALTER TABLE practice_items ADD COLUMN choices TEXT;
      ALTER TABLE practice_items ADD COLUMN cite TEXT;
      CREATE INDEX IF NOT EXISTS idx_practice_quiz ON practice_items(quiz_id);
      CREATE TABLE IF NOT EXISTS calendar_links (
        key TEXT PRIMARY KEY,
        calendar_id TEXT NOT NULL,
        event_id TEXT NOT NULL,
        hash TEXT NOT NULL,
        removed_by_user INTEGER NOT NULL DEFAULT 0
      );
    `,
  },
  {
    // Files are saved first, then read page by page, so a stopped import
    // continues where it was. Documents already here are finished.
    version: 11,
    sql: `
      ALTER TABLE documents ADD COLUMN state TEXT NOT NULL DEFAULT 'ready';
      ALTER TABLE documents ADD COLUMN pages_done INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE documents ADD COLUMN pages_total INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE documents ADD COLUMN topics TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE documents ADD COLUMN hash TEXT;
      ALTER TABLE documents ADD COLUMN error TEXT;
      ALTER TABLE documents ADD COLUMN tries INTEGER NOT NULL DEFAULT 0;
    `,
  },
  {
    // What was finished, kept apart from tasks so removing or repeating a task
    // never takes a stone out of the pond; and goals with their milestones.
    version: 12,
    sql: `
      CREATE TABLE IF NOT EXISTS finished (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_finished_at ON finished(at DESC);
      INSERT OR IGNORE INTO finished (id, kind, title, at)
        SELECT 'task:' || id, 'task', title, completed_at FROM tasks WHERE completed_at IS NOT NULL;
      CREATE TABLE IF NOT EXISTS goals (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        milestones TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL
      );
    `,
  },
];

// Exported for testing. Applies every migration whose version exceeds the DB's
// current user_version, in ascending order, each in its own transaction.
export async function runMigrations(database: SQLite.SQLiteDatabase): Promise<void> {
  const row = await database.getFirstAsync<{ user_version: number }>(
    "PRAGMA user_version",
  );
  let current = row?.user_version ?? 0;
  for (const m of MIGRATIONS) {
    if (m.version <= current) continue;
    // Commit schema + version atomically so a crash can't leave a half-applied
    // migration that re-runs on next boot (safe only while migrations are
    // idempotent; future non-idempotent ones depend on this). PRAGMA cannot be
    // parameterized; m.version is a trusted integer literal.
    await database.withTransactionAsync(async () => {
      await database.execAsync(m.sql);
      await database.execAsync(`PRAGMA user_version = ${m.version}`);
    });
    current = m.version;
  }
}

// expo-sqlite's withTransactionAsync is not exclusive: two at once share one
// BEGIN, and one failing rolls back the other. Run them one after another.
// shortcut: a single write made outside a transaction can still land inside one;
// use withExclusiveTransactionAsync if that ever loses data. Never nest these.
export function queueTransactions(database: SQLite.SQLiteDatabase): void {
  const run = database.withTransactionAsync.bind(database);
  let last: Promise<unknown> = Promise.resolve();
  database.withTransactionAsync = (task) => {
    const next = last.then(() => run(task));
    last = next.catch(() => {});
    return next;
  };
}

export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (db) return db;
  if (dbPromise) return dbPromise;

  dbPromise = (async () => {
    const database = await SQLite.openDatabaseAsync("beginora.db");
    queueTransactions(database);
    await database.execAsync(`
      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('user', 'assistant', 'tool_result')),
        content TEXT NOT NULL,
        tool_call TEXT,
        tool_result TEXT,
        model_used TEXT,
        latency_ms INTEGER,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_messages_conversation
        ON messages(conversation_id, created_at);

      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        title TEXT,
        message_count INTEGER DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_conversations_updated
        ON conversations(updated_at DESC);

      CREATE TABLE IF NOT EXISTS memories (
        id TEXT PRIMARY KEY,
        category TEXT NOT NULL CHECK(category IN ('preference','fact','routine','contact_note','topic_interest')),
        content TEXT NOT NULL,
        source_message_id TEXT,
        confidence REAL DEFAULT 1.0,
        access_count INTEGER DEFAULT 0,
        created_at INTEGER NOT NULL,
        last_accessed INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_memories_confidence
        ON memories(confidence DESC);

      CREATE TABLE IF NOT EXISTS knowledge_files (
        id TEXT PRIMARY KEY,
        filename TEXT NOT NULL,
        file_size INTEGER DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS config (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sync_queue (
        id TEXT PRIMARY KEY,
        entity TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        operation TEXT NOT NULL CHECK(operation IN ('upsert','delete')),
        payload TEXT NOT NULL,
        attempts INTEGER DEFAULT 0,
        last_error TEXT,
        created_at INTEGER NOT NULL,
        next_retry INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_sync_queue_retry ON sync_queue(next_retry ASC);

      INSERT OR IGNORE INTO config (key, value) VALUES ('language', 'en');
      INSERT OR IGNORE INTO config (key, value) VALUES ('confirm_destructive_actions', 'true');
      INSERT OR IGNORE INTO config (key, value) VALUES ('cloud_sync_enabled', 'false');
    `);
    await runMigrations(database);
    db = database;
    return database;
  })().catch((err) => {
    // Reset so future calls can retry instead of returning the rejected promise forever
    dbPromise = null;
    throw err;
  });

  return dbPromise;
}

// On-disk byte size of the database file, for the diagnostics screen.
// expo-sqlite stores databases under documentDirectory/SQLite/.
// Closes the connection so the database file can be replaced (backup restore).
// The next getDatabase() call opens it again and runs any pending migrations.
export async function closeDatabase(): Promise<void> {
  const open = db ?? (dbPromise ? await dbPromise.catch(() => null) : null);
  db = null;
  dbPromise = null;
  await open?.closeAsync();
}

export const DATABASE_PATH = `${FileSystem.documentDirectory}SQLite/beginora.db`;

export async function getDatabaseSizeBytes(): Promise<number> {
  const path = `${FileSystem.documentDirectory}SQLite/beginora.db`;
  const info = await FileSystem.getInfoAsync(path);
  return info.exists ? info.size ?? 0 : 0;
}

// --- Messages ---

export async function saveMessage(message: Message): Promise<void> {
  const d = await getDatabase();
  await d.runAsync(
    `INSERT INTO messages (id, conversation_id, role, content, tool_call, tool_result, model_used, latency_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    message.id,
    message.conversationId,
    message.role,
    message.content,
    message.toolCall ?? null,
    message.toolResult ?? null,
    message.modelUsed ?? null,
    message.latencyMs ?? null,
    message.createdAt,
  );
}

// Update a message's tool result after a deferred (confirmed/declined) action.
export async function updateMessageToolResult(
  id: string,
  toolResult: string,
): Promise<void> {
  const d = await getDatabase();
  await d.runAsync(
    "UPDATE messages SET tool_result = ? WHERE id = ?",
    toolResult,
    id,
  );
}

export async function getMessages(
  conversationId: string,
  limit = 50,
): Promise<Message[]> {
  const d = await getDatabase();
  // Newest `limit` messages, returned oldest-first for display.
  const rows = await d.getAllAsync<Message>(
    `SELECT * FROM (
       SELECT id, conversation_id AS conversationId, role, content, tool_call AS toolCall,
              tool_result AS toolResult, model_used AS modelUsed, latency_ms AS latencyMs,
              created_at AS createdAt
       FROM messages
       WHERE conversation_id = ?
       ORDER BY created_at DESC
       LIMIT ?
     ) ORDER BY createdAt ASC`,
    conversationId,
    limit,
  );
  return rows;
}

export async function deleteConversation(
  conversationId: string,
): Promise<void> {
  const d = await getDatabase();
  await d.withTransactionAsync(async () => {
    await d.runAsync(
      "DELETE FROM messages WHERE conversation_id = ?",
      conversationId,
    );
    await d.runAsync(
      "DELETE FROM conversations WHERE id = ?",
      conversationId,
    );
  });
}

// --- Config ---

export async function getConfig(key: string): Promise<string | null> {
  const d = await getDatabase();
  const row = await d.getFirstAsync<{ value: string }>(
    "SELECT value FROM config WHERE key = ?",
    key,
  );
  return row?.value ?? null;
}

export async function setConfig(key: string, value: string): Promise<void> {
  const d = await getDatabase();
  await d.runAsync(
    "INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)",
    key,
    value,
  );
}

export async function deleteConfig(key: string): Promise<void> {
  const d = await getDatabase();
  await d.runAsync("DELETE FROM config WHERE key = ?", key);
}

// --- Conversations ---

export async function createConversation(id: string, title?: string): Promise<void> {
  const d = await getDatabase();
  const now = Date.now();
  await d.runAsync(
    `INSERT INTO conversations (id, title, message_count, created_at, updated_at)
     VALUES (?, ?, 0, ?, ?)`,
    id,
    title ?? null,
    now,
    now,
  );
}

export async function getLatestConversation(): Promise<Conversation | null> {
  const d = await getDatabase();
  const row = await d.getFirstAsync<{
    id: string;
    title: string | null;
    message_count: number;
    created_at: number;
    updated_at: number;
  }>(
    `SELECT id, title, message_count, created_at, updated_at
     FROM conversations
     ORDER BY updated_at DESC
     LIMIT 1`,
  );
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    messageCount: row.message_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function getAllConversations(): Promise<Conversation[]> {
  const d = await getDatabase();
  const rows = await d.getAllAsync<{
    id: string;
    title: string | null;
    message_count: number;
    created_at: number;
    updated_at: number;
  }>(
    `SELECT id, title, message_count, created_at, updated_at
     FROM conversations
     ORDER BY updated_at DESC`,
  );
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    messageCount: r.message_count,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export interface ConversationWithPreview extends Conversation {
  preview: string | null;
}

export async function getAllConversationsWithPreview(): Promise<ConversationWithPreview[]> {
  const d = await getDatabase();
  const rows = await d.getAllAsync<{
    id: string;
    title: string | null;
    message_count: number;
    created_at: number;
    updated_at: number;
    preview: string | null;
  }>(
    `SELECT c.id, c.title, c.message_count, c.created_at, c.updated_at,
            (SELECT content FROM messages WHERE conversation_id = c.id AND role = 'user' ORDER BY created_at ASC LIMIT 1) as preview
     FROM conversations c
     WHERE c.message_count > 0
     ORDER BY c.updated_at DESC
     LIMIT 100`,
  );
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    messageCount: r.message_count,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    preview: r.preview,
  }));
}

export async function updateConversationTitle(
  id: string,
  title: string,
): Promise<void> {
  const d = await getDatabase();
  await d.runAsync(
    "UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?",
    title,
    Date.now(),
    id,
  );
}

export async function touchConversation(id: string): Promise<void> {
  const d = await getDatabase();
  await d.runAsync(
    "UPDATE conversations SET message_count = message_count + 1, updated_at = ? WHERE id = ?",
    Date.now(),
    id,
  );
}

// --- Memories ---

export async function saveMemory(memory: {
  id: string;
  category: Memory["category"];
  content: string;
  sourceMessageId?: string;
  confidence?: number;
}): Promise<void> {
  const d = await getDatabase();
  const now = Date.now();
  await d.runAsync(
    `INSERT OR REPLACE INTO memories (id, category, content, source_message_id, confidence, access_count, created_at, last_accessed)
     VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
    memory.id,
    memory.category,
    memory.content,
    memory.sourceMessageId ?? null,
    memory.confidence ?? 1.0,
    now,
    now,
  );
}

export async function getAllMemories(): Promise<Memory[]> {
  const d = await getDatabase();
  const rows = await d.getAllAsync<{
    id: string;
    category: Memory["category"];
    content: string;
    source_message_id: string | null;
    confidence: number;
    access_count: number;
    created_at: number;
    last_accessed: number;
  }>(
    `SELECT id, category, content, source_message_id, confidence, access_count, created_at, last_accessed
     FROM memories
     WHERE confidence > 0.1
     ORDER BY confidence DESC, last_accessed DESC`,
  );
  return rows.map((r) => ({
    id: r.id,
    category: r.category,
    content: r.content,
    sourceMessageId: r.source_message_id,
    confidence: r.confidence,
    accessCount: r.access_count,
    createdAt: r.created_at,
    lastAccessed: r.last_accessed,
  }));
}

export async function getTopMemories(limit = 15): Promise<Memory[]> {
  const d = await getDatabase();
  const now = Date.now();
  const rows = await d.getAllAsync<{
    id: string;
    category: Memory["category"];
    content: string;
    source_message_id: string | null;
    confidence: number;
    access_count: number;
    created_at: number;
    last_accessed: number;
  }>(
    `SELECT id, category, content, source_message_id, confidence, access_count, created_at, last_accessed
     FROM memories
     WHERE confidence > 0.2
     ORDER BY (confidence * (1.0 + access_count * 0.1) * (1.0 / (1.0 + (? - last_accessed) / 2592000000.0))) DESC
     LIMIT ?`,
    now,
    limit,
  );
  return rows.map((r) => ({
    id: r.id,
    category: r.category,
    content: r.content,
    sourceMessageId: r.source_message_id,
    confidence: r.confidence,
    accessCount: r.access_count,
    createdAt: r.created_at,
    lastAccessed: r.last_accessed,
  }));
}

export async function bumpMemoryAccess(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const d = await getDatabase();
  const placeholders = ids.map(() => "?").join(",");
  await d.runAsync(
    `UPDATE memories SET access_count = access_count + 1, last_accessed = ? WHERE id IN (${placeholders})`,
    Date.now(),
    ...ids,
  );
}

export async function findMemoryByContent(content: string): Promise<Memory | null> {
  const d = await getDatabase();
  // Simple substring search — enough for dedup
  const row = await d.getFirstAsync<{
    id: string;
    category: Memory["category"];
    content: string;
    source_message_id: string | null;
    confidence: number;
    access_count: number;
    created_at: number;
    last_accessed: number;
  }>(
    `SELECT id, category, content, source_message_id, confidence, access_count, created_at, last_accessed
     FROM memories
     WHERE content = ?
     LIMIT 1`,
    content,
  );
  if (!row) return null;
  return {
    id: row.id,
    category: row.category,
    content: row.content,
    sourceMessageId: row.source_message_id,
    confidence: row.confidence,
    accessCount: row.access_count,
    createdAt: row.created_at,
    lastAccessed: row.last_accessed,
  };
}

export async function decayMemories(): Promise<void> {
  const d = await getDatabase();
  const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
  // Reduce confidence of memories not accessed in 30 days
  await d.runAsync(
    `UPDATE memories SET confidence = confidence * 0.9
     WHERE last_accessed < ? AND confidence > 0.1`,
    thirtyDaysAgo,
  );
  // Delete very low confidence memories
  await d.runAsync("DELETE FROM memories WHERE confidence <= 0.1");
}

export async function deleteMemory(id: string): Promise<void> {
  const d = await getDatabase();
  await d.runAsync("DELETE FROM memories WHERE id = ?", id);
}

// --- Knowledge Files ---

export async function saveKnowledgeFile(file: {
  id: string;
  filename: string;
  fileSize: number;
}): Promise<void> {
  const d = await getDatabase();
  await d.runAsync(
    `INSERT INTO knowledge_files (id, filename, file_size, created_at)
     VALUES (?, ?, ?, ?)`,
    file.id,
    file.filename,
    file.fileSize,
    Date.now(),
  );
}

export async function getKnowledgeFiles(): Promise<KnowledgeFile[]> {
  const d = await getDatabase();
  const rows = await d.getAllAsync<{
    id: string;
    filename: string;
    file_size: number;
    created_at: number;
  }>(
    `SELECT id, filename, file_size, created_at
     FROM knowledge_files
     ORDER BY created_at ASC`,
  );
  return rows.map((r) => ({
    id: r.id,
    filename: r.filename,
    fileSize: r.file_size,
    createdAt: r.created_at,
  }));
}

export async function deleteKnowledgeFile(id: string): Promise<void> {
  const d = await getDatabase();
  await d.runAsync("DELETE FROM knowledge_files WHERE id = ?", id);
}

// --- Documents & chunks (RAG) ---

// Embeddings persist as raw little-endian float32 bytes in a BLOB column. These
// helpers copy through fresh buffers so a Float32Array view is always valid,
// regardless of the source array's byteOffset/alignment.
function f32ToBytes(vec: Float32Array): Uint8Array {
  return new Uint8Array(vec.buffer, vec.byteOffset, vec.byteLength).slice();
}

function bytesToF32(bytes: Uint8Array): Float32Array {
  const copy = bytes.slice(); // fresh, 0-offset buffer → safe Float32Array view
  return new Float32Array(copy.buffer, 0, Math.floor(copy.byteLength / 4));
}

// Chunk text of one document, in order, for re-embedding with a new model.
export async function getDocumentChunkTexts(documentId: string): Promise<{ id: string; text: string }[]> {
  const d = await getDatabase();
  return d.getAllAsync<{ id: string; text: string }>(
    "SELECT id, text FROM chunks WHERE document_id = ? ORDER BY ordinal",
    documentId,
  );
}

// Replaces a document's vectors and records the model that made them, atomically.
export async function replaceEmbeddings(
  documentId: string,
  embedModel: string,
  vectors: { id: string; embedding: Float32Array }[],
): Promise<void> {
  const d = await getDatabase();
  await d.withTransactionAsync(async () => {
    for (const v of vectors) {
      await d.runAsync("UPDATE chunks SET embedding = ? WHERE id = ?", f32ToBytes(v.embedding), v.id);
    }
    await d.runAsync("UPDATE documents SET embed_model = ? WHERE id = ?", embedModel, documentId);
  });
}

export interface NewChunk {
  id: string;
  documentId: string;
  ordinal: number;
  page: number | null;
  text: string;
  tokenCount: number;
  embedding: Float32Array | null; // null until a search model is installed
}

// Writes a document and its chunks in one transaction, replacing any chunks the
// document had before (re-indexing a Study note keeps its id).
export async function saveDocumentWithChunks(doc: DocumentRecord, chunks: NewChunk[]): Promise<void> {
  const d = await getDatabase();
  const now = Date.now();
  await d.withTransactionAsync(async () => {
    await d.runAsync("DELETE FROM chunks WHERE document_id = ?", doc.id);
    await d.runAsync(
      `INSERT OR REPLACE INTO documents (id, filename, mime, size_bytes, chunk_count, created_at, embed_model, course_id, file_uri)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      doc.id, doc.filename, doc.mime, doc.sizeBytes, doc.chunkCount, doc.createdAt, doc.embedModel, doc.courseId, doc.fileUri,
    );
    for (const c of chunks) {
      await d.runAsync(
        `INSERT INTO chunks (id, document_id, ordinal, page, text, token_count, embedding, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        c.id, c.documentId, c.ordinal, c.page, c.text, c.tokenCount, c.embedding ? f32ToBytes(c.embedding) : null, now,
      );
    }
  });
}

export async function getDocuments(): Promise<DocumentRecord[]> {
  const d = await getDatabase();
  const rows = await d.getAllAsync<{
    id: string;
    filename: string;
    mime: string | null;
    size_bytes: number;
    chunk_count: number;
    created_at: number;
    embed_model: string | null;
    course_id: string | null;
    file_uri: string | null;
    state: NonNullable<DocumentRecord["state"]>;
    pages_done: number;
    pages_total: number;
    topics: string;
    hash: string | null;
    error: string | null;
  }>(
    `SELECT id, filename, mime, size_bytes, chunk_count, created_at, embed_model, course_id, file_uri,
            state, pages_done, pages_total, topics, hash, error
     FROM documents ORDER BY created_at DESC`,
  );
  return rows.map((r) => ({
    id: r.id,
    filename: r.filename,
    mime: r.mime,
    sizeBytes: r.size_bytes,
    chunkCount: r.chunk_count,
    createdAt: r.created_at,
    embedModel: r.embed_model,
    courseId: r.course_id,
    fileUri: r.file_uri,
    state: r.state,
    pagesDone: r.pages_done,
    pagesTotal: r.pages_total,
    topics: JSON.parse(r.topics),
    hash: r.hash,
    error: r.error,
  }));
}

// Read documents with text that no search model has indexed yet.
export async function getUnembeddedDocuments(): Promise<string[]> {
  const d = await getDatabase();
  const rows = await d.getAllAsync<{ id: string }>(
    "SELECT DISTINCT d.id FROM documents d JOIN chunks c ON c.document_id = d.id WHERE d.state = 'ready' AND c.embedding IS NULL",
  );
  return rows.map((r) => r.id);
}

// Deletes a document and its chunks atomically.
export async function deleteDocument(id: string): Promise<void> {
  const d = await getDatabase();
  await d.withTransactionAsync(async () => {
    await d.runAsync("DELETE FROM chunks WHERE document_id = ?", id);
    await d.runAsync("DELETE FROM documents WHERE id = ?", id);
  });
}

type ChunkRow = {
  id: string;
  document_id: string;
  ordinal: number;
  page: number | null;
  text: string;
  embedding: Uint8Array | null;
  embed_model: string | null;
};

const CHUNK_SELECT = `SELECT c.id, c.document_id, c.ordinal, c.page, c.text, c.embedding, d.embed_model
  FROM chunks c LEFT JOIN documents d ON d.id = c.document_id`;

function toChunks(rows: ChunkRow[]): StoredChunk[] {
  const out: StoredChunk[] = [];
  for (const r of rows) {
    out.push({
      id: r.id,
      documentId: r.document_id,
      ordinal: r.ordinal,
      page: r.page,
      text: r.text,
      // Empty until indexed: word search and quizzes only need the text.
      embedding: r.embedding ? bytesToF32(r.embedding) : new Float32Array(0),
      embedModel: r.embed_model,
    });
  }
  return out;
}

// Loads every chunk for the brute-force cosine retriever. Personal-scale
// corpora (dozens of docs, a few thousand chunks) fit comfortably in memory.
export async function getAllChunks(): Promise<StoredChunk[]> {
  const d = await getDatabase();
  return toChunks(await d.getAllAsync<ChunkRow>(CHUNK_SELECT));
}

// Chunks of one Study course's files and notes only.
export async function getCourseChunks(courseId: string): Promise<StoredChunk[]> {
  const d = await getDatabase();
  return toChunks(await d.getAllAsync<ChunkRow>(`${CHUNK_SELECT} WHERE d.course_id = ?`, courseId));
}

// One document's chunks in reading order, for the Study reader and summaries.
export async function getDocumentChunks(documentId: string): Promise<{ id: string; ordinal: number; page: number | null; text: string }[]> {
  const d = await getDatabase();
  return d.getAllAsync("SELECT id, ordinal, page, text FROM chunks WHERE document_id = ? ORDER BY ordinal", documentId);
}

// --- MCP clients (Fase 6) ---

export interface McpClientRow {
  id: string;
  name: string;
  token: string;
  created_at: number;
  last_seen: number | null;
}

export async function insertMcpClient(row: McpClientRow): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    "INSERT INTO mcp_clients (id, name, token, created_at, last_seen) VALUES (?, ?, ?, ?, ?)",
    [row.id, row.name, row.token, row.created_at, row.last_seen],
  );
}

export async function selectMcpClients(): Promise<McpClientRow[]> {
  const db = await getDatabase();
  return db.getAllAsync<McpClientRow>(
    "SELECT id, name, token, created_at, last_seen FROM mcp_clients ORDER BY created_at DESC",
  );
}

export async function deleteMcpClient(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync("DELETE FROM mcp_clients WHERE id = ?", [id]);
}

export async function deleteAllMcpClients(): Promise<void> {
  const db = await getDatabase();
  await db.runAsync("DELETE FROM mcp_clients");
}

export async function touchMcpClient(token: string, at: number): Promise<void> {
  const db = await getDatabase();
  await db.runAsync("UPDATE mcp_clients SET last_seen = ? WHERE token = ?", [at, token]);
}

// --- Tasks (Beginora core) ---

export interface Task {
  id: string;
  title: string;
  firstAction: string | null;
  steps: string[];
  reminderId: string | null;
  status: "pending" | "active" | "done" | "snoozed";
  priority: number;
  dueAt: number | null;
  completedAt: number | null;
  createdAt: number;
  updatedAt: number;
  notes?: string | null;
  repeat?: Repeat;
  project?: string | null;
}

export type Repeat = "never" | "daily" | "weekdays" | "weekly";

async function insertTaskRow(d: SQLite.SQLiteDatabase, task: Task): Promise<void> {
  await d.runAsync(
    `INSERT OR REPLACE INTO tasks
       (id, title, first_action, steps, reminder_id, status, priority, due_at, completed_at, created_at, updated_at, notes, repeat, project)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    task.id, task.title, task.firstAction ?? null, JSON.stringify(task.steps), task.reminderId,
    task.status,
    task.priority, task.dueAt ?? null, task.completedAt ?? null,
    task.createdAt, task.updatedAt, task.notes ?? null, task.repeat ?? "never", task.project ?? null,
  );
}

export async function saveTask(task: Task): Promise<void> {
  const d = await getDatabase();
  await insertTaskRow(d, task);
}

export async function saveTaskWithPlan(
  task: Task,
  firstAction: string,
  steps: string[],
): Promise<void> {
  const d = await getDatabase();
  const unplannedTask: Task = { ...task, firstAction: null, steps: [] };
  await d.withTransactionAsync(async () => {
    await insertTaskRow(d, unplannedTask);
    await d.runAsync(
      "UPDATE tasks SET first_action = ?, steps = ?, updated_at = ? WHERE id = ?",
      firstAction,
      JSON.stringify(steps),
      task.updatedAt,
      task.id,
    );
  });
}

function parseTaskSteps(value: unknown): string[] {
  if (typeof value !== "string") return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((step): step is string => typeof step === "string" && step.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

export async function getTasks(status?: Task["status"]): Promise<Task[]> {
  const d = await getDatabase();
  const rows = status
    ? await d.getAllAsync<any>(
        `SELECT * FROM tasks WHERE status = ? ORDER BY priority DESC, created_at DESC`,
        status,
      )
    : await d.getAllAsync<any>(
        `SELECT * FROM tasks ORDER BY priority DESC, created_at DESC`,
      );
  return rows.map((r) => ({
    id: r.id, title: r.title, firstAction: r.first_action,
    steps: parseTaskSteps(r.steps), reminderId: r.reminder_id ?? null,
    status: r.status, priority: r.priority, dueAt: r.due_at,
    completedAt: r.completed_at, createdAt: r.created_at, updatedAt: r.updated_at,
    notes: r.notes ?? null, repeat: (r.repeat ?? "never") as Repeat, project: r.project ?? null,
  }));
}

export async function updateTaskStatus(
  id: string,
  status: Task["status"],
  updatedAt = Date.now(),
): Promise<void> {
  const d = await getDatabase();
  const completedAt = status === "done" ? updatedAt : null;
  await d.runAsync(
    `UPDATE tasks SET status = ?, completed_at = ?, updated_at = ? WHERE id = ?`,
    status, completedAt, updatedAt, id,
  );
}

export async function updateTaskFirstAction(
  id: string,
  firstAction: string,
): Promise<void> {
  const d = await getDatabase();
  await d.runAsync(
    `UPDATE tasks SET first_action = ?, updated_at = ? WHERE id = ?`,
    firstAction, Date.now(), id,
  );
}

export async function updateTaskPlan(
  id: string,
  firstAction: string,
  steps: string[],
): Promise<void> {
  const d = await getDatabase();
  await d.runAsync(
    "UPDATE tasks SET first_action = ?, steps = ?, updated_at = ? WHERE id = ?",
    firstAction,
    JSON.stringify(steps),
    Date.now(),
    id,
  );
}

export async function updateTaskReminderId(
  id: string,
  reminderId: string | null,
): Promise<void> {
  const d = await getDatabase();
  await d.runAsync(
    "UPDATE tasks SET reminder_id = ?, updated_at = ? WHERE id = ?",
    reminderId,
    Date.now(),
    id,
  );
}

export type TaskOutcome =
  | "started"
  | "completed"
  | "snoozed"
  | "wrong_moment"
  | "stopped"
  | "retried";

export interface TaskOutcomeRecord {
  id: number;
  taskId: string;
  outcome: TaskOutcome;
  createdAt: number;
}

export async function recordTaskOutcome(
  taskId: string,
  outcome: TaskOutcome,
): Promise<void> {
  const d = await getDatabase();
  await d.runAsync(
    "INSERT INTO task_outcomes (task_id, outcome, created_at) VALUES (?, ?, ?)",
    taskId,
    outcome,
    Date.now(),
  );
}

export async function updateTaskStatusAndRecordOutcome(
  id: string,
  status: Task["status"],
  outcome: TaskOutcome,
  updatedAt = Date.now(),
): Promise<void> {
  const d = await getDatabase();
  const completedAt = status === "done" ? updatedAt : null;
  await d.withTransactionAsync(async () => {
    await d.runAsync(
      "UPDATE tasks SET status = ?, completed_at = ?, updated_at = ? WHERE id = ?",
      status,
      completedAt,
      updatedAt,
      id,
    );
    await d.runAsync(
      "INSERT INTO task_outcomes (task_id, outcome, created_at) VALUES (?, ?, ?)",
      id,
      outcome,
      updatedAt,
    );
  });
}

export async function getTaskOutcomes(taskId: string, limit = 10): Promise<TaskOutcomeRecord[]> {
  const d = await getDatabase();
  const rows = await d.getAllAsync<{
    id: number;
    task_id: string;
    outcome: TaskOutcome;
    created_at: number;
  }>(
    "SELECT id, task_id, outcome, created_at FROM task_outcomes WHERE task_id = ? ORDER BY created_at DESC LIMIT ?",
    taskId,
    limit,
  );
  return rows.map((row) => ({
    id: row.id,
    taskId: row.task_id,
    outcome: row.outcome,
    createdAt: row.created_at,
  }));
}

export async function deleteTask(id: string): Promise<void> {
  const d = await getDatabase();
  await d.withTransactionAsync(async () => {
    await d.runAsync("DELETE FROM task_outcomes WHERE task_id = ?", id);
    await d.runAsync("DELETE FROM tasks WHERE id = ?", id);
  });
}

// Title, notes, time and repeat edited together from the task form.
export async function updateTaskDetails(
  id: string,
  fields: { title: string; notes: string | null; dueAt: number | null; repeat: Repeat; steps: string[]; project: string | null },
): Promise<void> {
  const d = await getDatabase();
  await d.runAsync(
    "UPDATE tasks SET title = ?, notes = ?, due_at = ?, repeat = ?, steps = ?, project = ?, updated_at = ? WHERE id = ?",
    fields.title, fields.notes, fields.dueAt, fields.repeat, JSON.stringify(fields.steps), fields.project, Date.now(), id,
  );
}

// A repeating task moves to its next time instead of staying done. It keeps
// when it was last finished, so today's progress still counts it.
export async function rollTaskForward(id: string, dueAt: number, completedAt = Date.now()): Promise<void> {
  const d = await getDatabase();
  await d.runAsync(
    "UPDATE tasks SET status = 'pending', completed_at = ?, due_at = ?, updated_at = ? WHERE id = ?",
    completedAt, dueAt, completedAt, id,
  );
}

// --- Finished things (the stones in the pond) ---

export type FinishedKind = "task" | "step" | "focus" | "routine" | "quiz" | "milestone";

export interface Finished {
  id: string;
  kind: FinishedKind;
  title: string;
  at: number;
}

// The same id counts once, so ticking a task on and off lays one stone.
export async function logFinished(f: Finished): Promise<void> {
  const d = await getDatabase();
  await d.runAsync("INSERT OR IGNORE INTO finished (id, kind, title, at) VALUES (?, ?, ?, ?)", f.id, f.kind, f.title, f.at);
}

export async function unlogFinished(id: string): Promise<void> {
  const d = await getDatabase();
  await d.runAsync("DELETE FROM finished WHERE id = ?", id);
}

export async function getFinished(since = 0): Promise<Finished[]> {
  const d = await getDatabase();
  return d.getAllAsync<Finished>("SELECT id, kind, title, at FROM finished WHERE at >= ? ORDER BY at DESC", since);
}

// How often each task was started or put down since a time.
export async function getOutcomesSince(since: number): Promise<TaskOutcomeRecord[]> {
  const d = await getDatabase();
  return d.getAllAsync<TaskOutcomeRecord>("SELECT id, task_id AS taskId, outcome, created_at AS createdAt FROM task_outcomes WHERE created_at >= ?", since);
}

// --- Goals and milestones ---

export interface Milestone {
  title: string;
  done: boolean;
}

export interface Goal {
  id: string;
  title: string;
  milestones: Milestone[];
  createdAt: number;
}

export async function getGoals(): Promise<Goal[]> {
  const d = await getDatabase();
  const rows = await d.getAllAsync<{ id: string; title: string; milestones: string; created_at: number }>("SELECT * FROM goals ORDER BY created_at");
  return rows.map((r) => {
    let milestones: Milestone[] = [];
    try {
      milestones = JSON.parse(r.milestones) as Milestone[];
    } catch {
      // A damaged list shows as empty; the goal itself is kept.
    }
    return { id: r.id, title: r.title, milestones, createdAt: r.created_at };
  });
}

export async function saveGoal(g: Goal): Promise<void> {
  const d = await getDatabase();
  await d.runAsync("INSERT OR REPLACE INTO goals (id, title, milestones, created_at) VALUES (?, ?, ?, ?)", g.id, g.title, JSON.stringify(g.milestones), g.createdAt);
}

export async function deleteGoal(id: string): Promise<void> {
  const d = await getDatabase();
  await d.runAsync("DELETE FROM goals WHERE id = ?", id);
}

// --- Mood and journal ---

export interface JournalEntry {
  id: string;
  mood: string | null;
  title: string | null;
  body: string | null;
  tags: string[];
  createdAt: number;
}

export async function saveJournalEntry(entry: JournalEntry): Promise<void> {
  const d = await getDatabase();
  await d.runAsync(
    "INSERT OR REPLACE INTO journal_entries (id, mood, title, body, tags, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    entry.id, entry.mood, entry.title, entry.body, JSON.stringify(entry.tags), entry.createdAt,
  );
}

export async function getJournalEntries(sinceMs = 0): Promise<JournalEntry[]> {
  const d = await getDatabase();
  const rows = await d.getAllAsync<any>(
    "SELECT * FROM journal_entries WHERE created_at >= ? ORDER BY created_at DESC",
    sinceMs,
  );
  return rows.map((r) => ({
    id: r.id, mood: r.mood ?? null, title: r.title ?? null, body: r.body ?? null,
    tags: parseTaskSteps(r.tags), createdAt: r.created_at,
  }));
}

export async function deleteJournalEntry(id: string): Promise<void> {
  const d = await getDatabase();
  await d.runAsync("DELETE FROM journal_entries WHERE id = ?", id);
}

// --- Routines ---

export interface RoutineStep {
  title: string;
  minutes: number;
}

export interface Routine {
  id: string;
  name: string;
  emoji: string | null;
  steps: RoutineStep[];
  createdAt: number;
}

export async function saveRoutine(routine: Routine): Promise<void> {
  const d = await getDatabase();
  await d.runAsync(
    "INSERT OR REPLACE INTO routines (id, name, emoji, steps, created_at) VALUES (?, ?, ?, ?, ?)",
    routine.id, routine.name, routine.emoji, JSON.stringify(routine.steps), routine.createdAt,
  );
}

export async function getRoutines(): Promise<Routine[]> {
  const d = await getDatabase();
  const rows = await d.getAllAsync<any>("SELECT * FROM routines ORDER BY created_at ASC");
  return rows.map((r) => {
    let steps: RoutineStep[] = [];
    try {
      const parsed = JSON.parse(r.steps);
      if (Array.isArray(parsed)) {
        steps = parsed.filter((x) => x && typeof x.title === "string").map((x) => ({ title: x.title, minutes: Number(x.minutes) || 5 }));
      }
    } catch {}
    return { id: r.id, name: r.name, emoji: r.emoji ?? null, steps, createdAt: r.created_at };
  });
}

export async function deleteRoutine(id: string): Promise<void> {
  const d = await getDatabase();
  await d.runAsync("DELETE FROM routines WHERE id = ?", id);
}
