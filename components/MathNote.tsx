// A study note drawn with equations (KaTeX as MathML) in a WebView that
// grows to fit its content, so it sits inside a normal ScrollView.

import { useMemo, useState } from "react";
import { WebView } from "react-native-webview";
import { notePageHtml } from "../lib/study/note-html";
import { tx } from "../lib/ui/tr";
import { colors } from "../lib/theme";

export function MathNote({ body, size }: { body: string; size?: number }) {
  const [height, setHeight] = useState(40);
  const html = useMemo(
    () => notePageHtml(body, { text: colors.textPrimary, muted: colors.textSecondary, codeBg: colors.surfaceMuted, accent: colors.accent, size }),
    [body, size],
  );
  return (
    <WebView
      originWhitelist={["about:blank"]}
      source={{ html }}
      style={{ height, backgroundColor: "transparent" }}
      scrollEnabled={false}
      // Notes never load the web: no network, no files.
      javaScriptEnabled
      allowFileAccess={false}
      onShouldStartLoadWithRequest={(r) => r.url === "about:blank"}
      onMessage={(e) => {
        const h = Number(e.nativeEvent.data);
        if (h > 0 && Math.abs(h - height) > 2) setHeight(h + 8);
      }}
      accessibilityLabel={tx("Note with equations")}
    />
  );
}
