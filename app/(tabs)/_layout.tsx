import { Tabs } from "expo-router";
import { TabBar } from "../../components/TabBar";
import { colors } from "../../lib/theme";

export default function TabLayout() {
  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.bg } }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="tasks" />
      <Tabs.Screen name="study" />
      <Tabs.Screen name="talk" />
    </Tabs>
  );
}
