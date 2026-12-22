// Every task, by state and project, and every reminder.

import { useState } from "react";
import { FlatList, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Chip, Row, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { RemindersList } from "../../components/RemindersList";
import { taskMenu } from "../../components/TaskRow";
import { useTaskStore } from "../../lib/store/task-store";
import { dayLabel, timeLabel } from "../../lib/planner/schedule";
import { tr } from "../../lib/ui/tr";
import { colors, spacing } from "../../lib/theme";

type Filter = "all" | "pending" | "active" | "snoozed" | "done";

export default function AllTasksScreen() {
  const router = useRouter();
  const tasks = useTaskStore((s) => s.tasks);
  const [filter, setFilter] = useState<Filter>("all");
  const [project, setProject] = useState<string | null>(null);
  const projects = [...new Set(tasks.map((t) => t.project).filter((p): p is string => !!p))];
  const filters: [Filter, string][] = [
    ["all", tr("All", "Tutte")], ["pending", tr("To start", "Da iniziare")], ["active", tr("In progress", "In corso")], ["snoozed", tr("Snoozed", "Rimandate")], ["done", tr("Done", "Fatte")],
  ];
  return (
    <GlassScreen>
      <FlatList
        data={tasks.filter((t) => (filter === "all" || t.status === filter) && (!project || t.project === project))}
        keyExtractor={(t) => t.id}
        contentContainerStyle={[kit.screenPad, { gap: spacing.sm }]}
        ListHeaderComponent={
          <View style={{ gap: spacing.md, marginBottom: spacing.sm }}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[kit.chips, { flexWrap: "nowrap" }]}>
              {filters.map(([key, label]) => <Chip key={key} label={label} selected={filter === key} onPress={() => setFilter(key)} />)}
            </ScrollView>
            {projects.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[kit.chips, { flexWrap: "nowrap" }]}>
                <Chip label={tr("All projects", "Tutti i progetti")} selected={!project} onPress={() => setProject(null)} />
                {projects.map((p) => <Chip key={p} label={p} selected={project === p} onPress={() => setProject(p)} />)}
              </ScrollView>
            )}
            <RemindersList />
          </View>
        }
        ListEmptyComponent={<Text style={kit.muted}>{tr("No tasks here.", "Nessuna attività qui.")}</Text>}
        renderItem={({ item: t }) => (
          <Row
            title={t.title}
            sub={[t.dueAt !== null ? `${dayLabel(new Date(t.dueAt))} · ${timeLabel(new Date(t.dueAt))}` : "", t.project ?? "", t.status === "done" ? tr("Done", "Fatta") : ""].filter(Boolean).join(" · ") || undefined}
            onPress={() => router.push(`/task/${t.id}`)}
            right={
              <TouchableOpacity onPress={() => taskMenu(t, router)} accessibilityRole="button" accessibilityLabel={tr(`More for ${t.title}`, `Altro per ${t.title}`)} style={kit.iconBtn}>
                <Ionicons name="ellipsis-horizontal" size={22} color={colors.textMuted} />
              </TouchableOpacity>
            }
          />
        )}
      />
    </GlassScreen>
  );
}
