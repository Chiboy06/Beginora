// A config plugin given `microphonePermission: false` strips RECORD_AUDIO from
// the built app, which silently broke voice in 0.2.19 and 0.2.20.
import appJson from "../../../app.json";

test("no plugin blocks the microphone that voice needs", () => {
  expect(appJson.expo.android.permissions).toContain("android.permission.RECORD_AUDIO");
  for (const p of appJson.expo.plugins) {
    if (Array.isArray(p)) expect((p[1] as { microphonePermission?: unknown }).microphonePermission).not.toBe(false);
  }
});
