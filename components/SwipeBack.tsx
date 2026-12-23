// Slide a finger to the right anywhere on a page to go back. Android's own
// gesture only starts at the screen edge, and phones with buttons lack it.

import { useMemo, type ReactNode } from "react";
import { Keyboard, PanResponder, View } from "react-native";
import { usePathname, useRouter } from "expo-router";
import { canSwipeBack, isBackSwipe, isSwipeStart } from "../lib/ui/swipe-back";

export function SwipeBack({ children }: { children: ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const pan = useMemo(
    () =>
      PanResponder.create({
        // Lists that scroll sideways take the touch first, so they still work.
        onMoveShouldSetPanResponder: (_, g) => isSwipeStart(g) && canSwipeBack(path) && !Keyboard.isVisible(),
        onPanResponderRelease: (_, g) => {
          if (isBackSwipe(g) && router.canGoBack()) router.back();
        },
      }),
    [path, router],
  );
  return <View style={{ flex: 1 }} {...pan.panHandlers}>{children}</View>;
}
