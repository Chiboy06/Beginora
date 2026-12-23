// Study text that may hold formulas. They are drawn properly; with `plain`
// (long lists, where a drawn formula per row would be slow) they become
// ordinary letters such as λ₀ = c/f.

import { Text, View, type StyleProp, type TextStyle } from "react-native";
import { MathNote } from "../MathNote";
import { hasMath, mathToText } from "../../lib/study/math";

export function MathText({ children, style, plain, size, numberOfLines, header }: { children: string; style?: StyleProp<TextStyle>; plain?: boolean; size?: number; numberOfLines?: number; header?: boolean }) {
  if (plain || !hasMath(children)) {
    return <Text style={style} numberOfLines={numberOfLines} accessibilityRole={header ? "header" : undefined}>{mathToText(children)}</Text>;
  }
  // Taps go to the card or answer button around it.
  return (
    <View pointerEvents="none" accessible accessibilityLabel={mathToText(children)} accessibilityRole={header ? "header" : undefined}>
      <MathNote body={children} size={size} />
    </View>
  );
}
