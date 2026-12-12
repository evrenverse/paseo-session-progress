import { Icon, type PluginIconProps } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState, type ComponentType } from "react";
import { AccessibilityInfo, Animated, Easing, Platform } from "react-native";

const tints = new Map<string, ComponentType<PluginIconProps>>();

// A Lucide icon drawn in its own colour, where the host would draw it in its surface's colour.
// Cached, so a re-render hands the host the same component and nothing remounts.
export function tinted(name: string, color: string): ComponentType<PluginIconProps> {
  const key = `${name} ${color}`;
  let icon = tints.get(key);
  if (!icon) {
    icon = function TintedIcon({ size }: PluginIconProps) {
      return <Icon name={name} size={size} color={color} />;
    };
    tints.set(key, icon);
  }
  return icon;
}

function useReducedMotion(): boolean {
  // Still until the system answered, so a user who asked for less motion never sees it spin.
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled().then(
      (value) => active && setReduced(value),
      () => active && setReduced(false),
    );
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduced);
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  return reduced;
}

export function Spinner({ color, size }: { color: string; size: number }) {
  const turn = useRef(new Animated.Value(0)).current;
  const still = useReducedMotion();
  useEffect(() => {
    if (still) return;
    const loop = Animated.loop(
      Animated.timing(turn, { toValue: 1, duration: 1200, easing: Easing.linear, useNativeDriver: Platform.OS !== "web" }),
    );
    loop.start();
    return () => {
      loop.stop();
      turn.setValue(0);
    };
  }, [still, turn]);
  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });
  return (
    <Animated.View style={{ width: size, height: size, transform: [{ rotate }] }}>
      <Icon name="LoaderCircle" size={size} color={color} />
    </Animated.View>
  );
}
