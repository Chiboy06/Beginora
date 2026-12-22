jest.mock("../../connectors/permission-service", () => ({ readConnectorPermissionStates: jest.fn(async () => ({ "local-reminders": "granted", "android-voice-input": "not_requested" })) }));
jest.mock("../../storage/database", () => ({
  getTasks: jest.fn(async () => [{}]),
  getFinished: jest.fn(async () => []),
  getDocuments: jest.fn(async () => [{ courseId: null }]),
  getJournalEntries: jest.fn(async () => { throw new Error("database busy"); }),
}));
jest.mock("../../study/ai", () => ({ aiReady: jest.fn(async () => false) }));

import { prefs } from "../../store/prefs";
import { guideDone, seenDone } from "../guide";

test("ticks what is really done, plus what the user ticked, and survives a failed check", async () => {
  expect(await seenDone()).toEqual(["alerts", "task"]);
  prefs.guideTicks = ["model", "task"];
  expect(await guideDone()).toEqual(["alerts", "model", "task"]);
});
