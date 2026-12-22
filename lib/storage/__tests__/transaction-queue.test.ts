import { queueTransactions } from "../database";

test("transactions run one at a time, and a failed one does not stop the next", async () => {
  const log: string[] = [];
  const db = {
    async withTransactionAsync(task: () => Promise<void>) {
      log.push("begin");
      try {
        await task();
        log.push("commit");
      } catch (e) {
        log.push("rollback");
        throw e;
      }
    },
  };
  queueTransactions(db as never);
  const pause = () => new Promise<void>((r) => setTimeout(r, 5));
  const first = db.withTransactionAsync(async () => {
    await pause();
    throw new Error("no");
  });
  const second = db.withTransactionAsync(pause);
  await expect(first).rejects.toThrow("no");
  await second;
  expect(log).toEqual(["begin", "rollback", "begin", "commit"]);
});
