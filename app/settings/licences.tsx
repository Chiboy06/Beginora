// Open source software in the app, with the notices its licences ask for.

import { useState } from "react";
import { FlatList, Text } from "react-native";
import licences from "../../assets/licences.json";
import { Card, Row, SectionTitle, kit } from "../../components/Kit";
import { GlassScreen } from "../../components/GlassSurface";
import { tr } from "../../lib/ui/tr";
import { spacing } from "../../lib/theme";

const TEXTS = licences.texts as Record<string, string>;

// Parts that do not come from npm.
const NATIVE = [
  ["llama.cpp", "MIT", "Copyright (c) 2023-2026 The ggml authors"],
  ["PdfBox-Android", "Apache-2.0", "Copyright The Apache Software Foundation, Tom Roush"],
  ["Google ML Kit text recognition", "Google APIs Terms of Service", "developers.google.com/ml-kit/terms"],
];

export default function LicencesScreen() {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <GlassScreen>
      <FlatList
        data={[...NATIVE, ...licences.packages]}
        keyExtractor={(p, i) => `${p[0]}:${i}`}
        contentContainerStyle={[kit.screenPad, { gap: spacing.xs }]}
        ListHeaderComponent={
          <>
            <Text style={kit.body}>{tr("Beginora is MIT licensed and built on the work of many people. Tap a licence to read it in full.", "Beginora ha licenza MIT e nasce dal lavoro di molte persone. Tocca una licenza per leggerla.")}</Text>
            {Object.keys(TEXTS).sort().map((id) => (
              <Card key={id} style={{ marginTop: spacing.sm }}>
                <Row title={id} onPress={() => setOpen(open === id ? null : id)} />
                {open === id && <Text style={kit.muted} selectable>{TEXTS[id]}</Text>}
              </Card>
            ))}
            <SectionTitle>{tr("Software", "Software")}</SectionTitle>
          </>
        }
        renderItem={({ item: [name, licence, holder] }) => <Text style={kit.muted}>{`${name} · ${licence}${holder ? `\n${holder}` : ""}`}</Text>}
      />
    </GlassScreen>
  );
}
