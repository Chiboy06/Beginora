jest.mock("uuid", () => ({ v4: () => "test-conversation" }));
jest.mock("../../orchestrator/orchestrator", () => ({
  processMessage: jest.fn(),
  executeToolCall: jest.fn(),
}));
jest.mock("../../storage/database", () => ({
  saveMessage: jest.fn(),
  getMessages: jest.fn(),
  getConfig: jest.fn(),
  setConfig: jest.fn(),
  createConversation: jest.fn(),
  getLatestConversation: jest.fn(),
  updateConversationTitle: jest.fn(),
  touchConversation: jest.fn(),
  deleteConversation: jest.fn(),
  updateMessageToolResult: jest.fn(),
}));
jest.mock("../../llm/llm-engine", () => ({
  loadModel: jest.fn(),
  isLoaded: jest.fn(),
  getModelInfo: jest.fn(),
  stopGeneration: jest.fn(),
}));
jest.mock("../../llm/perf-config", () => ({
  getPerfSettings: jest.fn(),
  perfToLlmOptions: jest.fn(),
}));
jest.mock("../../orchestrator/memory-manager", () => ({ runMemoryDecay: jest.fn() }));
jest.mock("../../orchestrator/session-warmer", () => ({ warmSessionCache: jest.fn() }));
jest.mock("../../llm/session-cache", () => ({ clearPrefixSessionCache: jest.fn() }));
jest.mock("../notices", () => ({
  persistFailureNotice: jest.fn(() => "Storage warning"),
  modelLoadFailureNotice: jest.fn(() => "Model load warning"),
}));
jest.mock("expo-file-system/legacy", () => ({ getInfoAsync: jest.fn() }));
jest.mock("../../models/model-registry", () => ({
  ensureLegacyMigration: jest.fn(),
  getActiveModel: jest.fn(),
  setModelState: jest.fn(),
  listInstalled: jest.fn(async () => []),
  setActiveModel: jest.fn(),
}));

import * as FileSystem from "expo-file-system/legacy";
import * as database from "../../storage/database";
import * as llm from "../../llm/llm-engine";
import { getPerfSettings, perfToLlmOptions } from "../../llm/perf-config";
import { warmSessionCache } from "../../orchestrator/session-warmer";
import { runMemoryDecay } from "../../orchestrator/memory-manager";
import * as modelRegistry from "../../models/model-registry";
import { useChatStore } from "../chat-store";
import { prefs } from "../prefs";
import { clearPrefixSessionCache } from "../../llm/session-cache";

const selectedModel = {
  id: "model-1",
  displayName: "Test model",
  hfRepo: null,
  hfFile: null,
  filePath: "/models/test.gguf",
  quant: "Q4",
  sizeBytes: 10,
  minRamMb: null,
  chatTemplate: null,
  contextSize: 1024,
  role: "primary" as const,
  state: "ready" as const,
  resumeToken: null,
  sha256: null,
  isActive: true,
  createdAt: 1,
};

beforeEach(() => {
  jest.clearAllMocks();
  prefs.pendingModelLoad = undefined;
  (database.getConfig as jest.Mock).mockResolvedValue("en");
  (database.getLatestConversation as jest.Mock).mockResolvedValue(null);
  (modelRegistry.ensureLegacyMigration as jest.Mock).mockResolvedValue(undefined);
  (modelRegistry.getActiveModel as jest.Mock).mockResolvedValue(selectedModel);
  (modelRegistry.setModelState as jest.Mock).mockResolvedValue(undefined);
  (FileSystem.getInfoAsync as jest.Mock).mockResolvedValue({ exists: true });
  (getPerfSettings as jest.Mock).mockResolvedValue({ threads: 4 });
  (perfToLlmOptions as jest.Mock).mockReturnValue({ threads: 4 });
  (llm.isLoaded as jest.Mock).mockReturnValue(false);
  (llm.getModelInfo as jest.Mock).mockReturnValue({ loaded: false });
  (runMemoryDecay as jest.Mock).mockResolvedValue(undefined);
  (warmSessionCache as jest.Mock).mockResolvedValue(undefined);
  useChatStore.setState({
    language: "en",
    messages: [],
    modelLoaded: false,
    modelLoading: false,
    modelPath: null,
    notice: null,
  });
});

test("chat initialization completes while native model loading is still pending", async () => {
  let finishModelLoad!: () => void;
  const stalledModelLoad = new Promise<void>((resolve) => { finishModelLoad = resolve; });
  (llm.loadModel as jest.Mock).mockReturnValue(stalledModelLoad);

  let deadline: ReturnType<typeof setTimeout> | undefined;
  const result = await Promise.race([
    useChatStore.getState().init().then(() => "ready" as const),
    new Promise<"blocked">((resolve) => {
      deadline = setTimeout(() => resolve("blocked"), 150);
    }),
  ]);
  if (deadline) clearTimeout(deadline);

  expect(result).toBe("ready");
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  expect(llm.loadModel).toHaveBeenCalledTimes(1);
  expect(useChatStore.getState().modelLoading).toBe(true);

  finishModelLoad();
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  expect(useChatStore.getState().modelLoading).toBe(false);
});

test("a model load that never finished is not retried on the next launch", async () => {
  // Simulates a launch that crashed or hung mid-load: the marker was never cleared.
  prefs.pendingModelLoad = selectedModel.filePath;

  await useChatStore.getState().init();
  for (let i = 0; i < 12; i += 1) await Promise.resolve();

  expect(llm.loadModel).not.toHaveBeenCalled();
  expect(clearPrefixSessionCache).toHaveBeenCalledTimes(1);
  expect(useChatStore.getState().notice).toBe("Model load warning");
  expect(useChatStore.getState().modelLoading).toBe(false);
  expect(prefs.pendingModelLoad).toBeUndefined();
});

test("a successful startup load clears the in-progress marker", async () => {
  (llm.loadModel as jest.Mock).mockResolvedValue(undefined);

  await useChatStore.getState().init();
  for (let i = 0; i < 12; i += 1) await Promise.resolve();

  expect(llm.loadModel).toHaveBeenCalledTimes(1);
  expect(prefs.pendingModelLoad).toBeUndefined();
});

test("each launch opens a fresh chat; earlier chats are not loaded into it", async () => {
  (database.getLatestConversation as jest.Mock).mockResolvedValue({ id: "old", title: "Old chat" });
  (llm.loadModel as jest.Mock).mockResolvedValue(undefined);
  useChatStore.setState({ messages: [{ id: "m", conversationId: "old", role: "user", content: "hi", createdAt: 1 }] as never });

  await useChatStore.getState().init();

  expect(useChatStore.getState().messages).toEqual([]);
  expect(useChatStore.getState().conversationId).not.toBe("old");
  expect(database.getMessages).not.toHaveBeenCalled();
});

test("a chat model that is installed but not chosen is chosen and loaded when needed", async () => {
  (modelRegistry.getActiveModel as jest.Mock).mockResolvedValue(null);
  (modelRegistry.listInstalled as jest.Mock).mockResolvedValueOnce([{ ...selectedModel, id: "search", role: "embedding" }, selectedModel]);
  (llm.loadModel as jest.Mock).mockImplementation(async () => { (llm.isLoaded as jest.Mock).mockReturnValue(true); });

  expect(await useChatStore.getState().ensureModel()).toBe(true);
  expect(modelRegistry.setActiveModel).toHaveBeenCalledWith("model-1");
});

test("asking for the model retries one whose earlier load never finished", async () => {
  prefs.pendingModelLoad = selectedModel.filePath;
  (llm.loadModel as jest.Mock).mockImplementation(async () => { (llm.isLoaded as jest.Mock).mockReturnValue(true); });
  expect(await useChatStore.getState().ensureModel()).toBe(true);
});
