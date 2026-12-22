// The "..." menu for one task: edit, move to tomorrow, delete.

import { Alert } from "react-native";
import type { useRouter } from "expo-router";
import { useTaskStore } from "../lib/store/task-store";
import { addDays } from "../lib/planner/schedule";
import type { Task } from "../lib/storage/database";
import { tr } from "../lib/ui/tr";

export function taskMenu(t: Task, router: ReturnType<typeof useRouter>): void {
  const { updateDetails, removeTask } = useTaskStore.getState();
  Alert.alert(t.title, undefined, [
    { text: tr("Edit", "Modifica"), onPress: () => router.push({ pathname: "/task/edit", params: { id: t.id } }) },
    {
      text: t.dueAt !== null ? tr("Move to tomorrow", "Sposta a domani") : tr("Plan for tomorrow 9:00", "Pianifica domani alle 9:00"),
      onPress: () => {
        const base = t.dueAt !== null ? new Date(t.dueAt) : new Date(new Date().setHours(9, 0, 0, 0));
        // A late task moves to tomorrow at its own time, not to one day after it was due.
        const next = addDays(new Date(), 1);
        next.setHours(base.getHours(), base.getMinutes(), 0, 0);
        const dueAt = Math.max(next.getTime(), addDays(base, 1).getTime());
        void updateDetails(t.id, { title: t.title, notes: t.notes, steps: t.steps, repeat: t.repeat, project: t.project, dueAt, remind: !!t.reminderId || t.dueAt === null }).catch(() => {});
      },
    },
    {
      text: tr("Delete", "Elimina"),
      style: "destructive",
      onPress: () =>
        Alert.alert(tr("Delete this task?", "Eliminare questa attività?"), tr("Its reminder is cancelled too. This can't be undone.", "Anche il promemoria viene annullato. Non si può annullare."), [
          { text: tr("Cancel", "Annulla"), style: "cancel" },
          { text: tr("Delete", "Elimina"), style: "destructive", onPress: () => void removeTask(t.id).catch(() => {}) },
        ]),
    },
  ], { cancelable: true });
}
