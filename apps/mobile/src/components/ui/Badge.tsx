import { useMemo } from "react";
import { View, StyleSheet } from "react-native";
import { AppText as TextComponent } from "./AppText";
import { useResolveClassNames } from "uniwind";

interface BadgeProps {
  variant?: "default" | "outline" | "destructive" | "success" | "warning" | "info" | "label";
  size?: "sm" | "default" | "lg" | "control";
  className?: string;
  children: React.ReactNode;
  style?: any;
}

const variantStyles: Record<NonNullable<BadgeProps["variant"]>, string> = {
  default: "bg-blue-600 text-white border-blue-600",
  outline: "bg-transparent text-foreground border-input",
  destructive: "bg-red-500 text-white border-red-500",
  success: "bg-emerald-100 text-emerald-800 border-emerald-300",
  warning: "bg-amber-100 text-amber-800 border-amber-300",
  info: "bg-blue-100 text-blue-800 border-blue-300",
  label: "bg-gray-100 text-gray-700 border-gray-300",
};

const sizeStyles: Record<NonNullable<BadgeProps["size"]>, string> = {
  sm: "px-2 py-0.5 text-[10px] min-h-[20px]",
  default: "px-2.5 py-1 text-xs min-h-[22px]",
  lg: "px-3 py-1.5 text-sm min-h-[26px]",
  control: "px-3 py-1 text-sm min-h-[28px]",
};

export function Badge({
  variant = "default",
  size = "default",
  className = "",
  children,
  style,
}: BadgeProps) {
  const variantStyle = useResolveClassNames(variantStyles[variant]);
  const sizeStyle = useResolveClassNames(sizeStyles[size]);
  const extraStyle = useResolveClassNames(className);

  const baseStyle = useMemo(
    () => [styles.base, variantStyle, sizeStyle, extraStyle, style],
    [variantStyle, sizeStyle, extraStyle, style],
  );

  return (
    <View style={baseStyle}>
      <TextComponent style={styles.text} selectable={false}>
        {children}
      </TextComponent>
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: 9999,
    borderColor: "transparent",
  },
  text: {
    fontWeight: "500",
  },
});

export default Badge;
