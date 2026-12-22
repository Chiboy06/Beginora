// Settings > Online model: an optional OpenAI-compatible API with the user's
// own key. Alarms, reminders and tasks always stay on the phone.

import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, Switch, Text, TextInput, View } from "react-native";
import { Button, Card, Chip, SectionTitle, kit } from "../components/Kit";
import { GlassScreen } from "../components/GlassSurface";
import { prefs } from "../lib/store/prefs";
import { chatCompletionsUrl, getOnlineKey, setOnlineKey, testOnline } from "../lib/llm/remote-engine";
import { tx } from "../lib/ui/tr";
import { colors, spacing } from "../lib/theme";

// Starting points only; the user can type any OpenAI-compatible address.
const PROVIDERS = [
  { label: "OpenRouter", url: "https://openrouter.ai/api/v1", model: "meta-llama/llama-3.1-8b-instruct" },
  { label: "Groq", url: "https://api.groq.com/openai/v1", model: "llama-3.1-8b-instant" },
  { label: "OpenAI", url: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  { label: "Gemini", url: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-2.0-flash" },
  { label: "On my network", url: "http://192.168.1.10:1234/v1", model: "local-model" },
];

const MODES: { key: "off" | "fallback" | "always"; label: string; about: string }[] = [
  { key: "off", label: "Off", about: "Everything stays on the phone." },
  { key: "fallback", label: "When needed", about: "Local first: the phone model answers. Questions go online only when no phone model is loaded. Recommended." },
  { key: "always", label: "Always for questions", about: "Every question goes online, even with a phone model loaded. Actions still run on the phone." },
];

export default function OnlineAiScreen() {
  const [mode, setMode] = useState(prefs.onlineMode);
  const [baseUrl, setBaseUrl] = useState(prefs.onlineBaseUrl);
  const [model, setModel] = useState(prefs.onlineModel);
  const [key, setKey] = useState("");
  const [hasKey, setHasKey] = useState(false);
  const [sendMemories, setSendMemories] = useState(prefs.onlineSendMemories);
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    getOnlineKey().then((k) => setHasKey(!!k)).catch(() => {});
  }, []);

  const urlOk = !baseUrl.trim() || chatCompletionsUrl(baseUrl) !== null;

  const save = async () => {
    prefs.onlineBaseUrl = baseUrl;
    prefs.onlineModel = model;
    prefs.onlineMode = mode;
    prefs.onlineSendMemories = sendMemories;
    if (key.trim()) {
      await setOnlineKey(key);
      setHasKey(true);
      setKey("");
    }
    setStatus({ ok: true, message: tx("Saved.") });
  };

  const test = async () => {
    setTesting(true);
    setStatus(null);
    const k = key.trim() || (await getOnlineKey());
    setStatus(await testOnline({ url: chatCompletionsUrl(baseUrl), model: model.trim(), key: k }));
    setTesting(false);
  };

  const removeKey = async () => {
    await setOnlineKey("");
    setHasKey(false);
    prefs.onlineMode = "off";
    setMode("off");
    setStatus({ ok: true, message: tx("Key removed and online model turned off.") });
  };

  return (
    <GlassScreen>
      <ScrollView contentContainerStyle={[kit.screenPad, { gap: spacing.md }]} keyboardShouldPersistTaps="handled">
        <Text style={kit.sub}>
          {tx("Optional. Use your own API key for better answers to questions. Your questions are sent to the provider you choose, and the provider bills you. Alarms, reminders, texts and tasks never go online.")}
        </Text>

        <SectionTitle>{tx("When to use it")}</SectionTitle>
        <View style={kit.chips}>
          {MODES.map((m) => <Chip key={m.key} label={tx(m.label)} selected={mode === m.key} onPress={() => setMode(m.key)} />)}
        </View>
        <Text style={kit.muted}>{tx(MODES.find((m) => m.key === mode)?.about ?? "")}</Text>

        <SectionTitle>{tx("Provider")}</SectionTitle>
        <View style={kit.chips}>
          {PROVIDERS.map((p) => (
            <Chip key={p.label} label={tx(p.label)} selected={baseUrl === p.url} onPress={() => { setBaseUrl(p.url); setModel(p.model); }} />
          ))}
        </View>
        <Card style={{ gap: spacing.sm }}>
          <Text style={kit.muted}>{tx("Address (OpenAI-compatible, https)")}</Text>
          <TextInput
            value={baseUrl}
            onChangeText={setBaseUrl}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            placeholder="https://api.example.com/v1"
            placeholderTextColor={colors.textPlaceholder}
            style={kit.input}
            accessibilityLabel={tx("API address")}
          />
          {!urlOk && <Text style={{ color: colors.error }}>{tx("Use https, or http only for a computer on your home network.")}</Text>}
          <Text style={kit.muted}>{tx("Model name")}</Text>
          <TextInput
            value={model}
            onChangeText={setModel}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={tx("e.g. llama-3.1-8b-instant")}
            placeholderTextColor={colors.textPlaceholder}
            style={kit.input}
            accessibilityLabel={tx("Model name")}
          />
          <Text style={kit.muted}>{tx("API key")} {hasKey ? tx("(saved in secure storage)") : ""}</Text>
          <TextInput
            value={key}
            onChangeText={setKey}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            placeholder={hasKey ? tx("Leave empty to keep the saved key") : tx("Paste your API key")}
            placeholderTextColor={colors.textPlaceholder}
            style={kit.input}
            accessibilityLabel={tx("API key")}
          />
          <View style={kit.switchRow}>
            <Text style={kit.switchLabel}>{tx("Also send my memories with questions about me")}</Text>
            <Switch value={sendMemories} onValueChange={setSendMemories} trackColor={{ true: colors.accent, false: colors.border }} accessibilityLabel={tx("Send memories online")} />
          </View>
        </Card>

        <Button label={tx("Save")} onPress={save} disabled={!urlOk} />
        <Button label={tx("Test connection")} kind="secondary" onPress={test} disabled={testing || !urlOk || !baseUrl.trim() || !model.trim()} />
        {testing && <ActivityIndicator color={colors.accent} />}
        {status && <Text style={{ color: status.ok ? colors.success : colors.error }} accessibilityLiveRegion="polite">{status.message}</Text>}
        {hasKey && <Button label={tx("Remove key")} kind="danger" onPress={removeKey} />}
      </ScrollView>
    </GlassScreen>
  );
}
