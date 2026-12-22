// Puts a smaller step in front of the current one. False when it is already
// as small as the assistant can make it.

import { decompose } from "../ai/decomposer";
import { useTaskStore } from "../store/task-store";
import type { Task } from "../storage/database";
import { stepsOf } from "./pond";

export async function makeSmaller(task: Task): Promise<boolean> {
  const step = task.firstAction ?? task.title;
  const smaller = (await decompose(step)).firstAction;
  if (smaller.trim().toLowerCase() === step.trim().toLowerCase()) return false;
  const { all, at } = stepsOf(task);
  await useTaskStore.getState().setPlan(task.id, smaller, [...all.slice(0, at), smaller, ...all.slice(at)]);
  return true;
}
