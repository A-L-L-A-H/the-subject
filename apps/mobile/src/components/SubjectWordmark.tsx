import type { ColorValue } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import { withUniwind } from "uniwind";

const ThemedPath = withUniwind(Path);
const ThemedRect = withUniwind(Rect);

export function SubjectWordmark(props: {
  readonly height: number;
  readonly color?: ColorValue;
  readonly colorClassName?: string;
}) {
  const aspectRatio = 96 / 56;
  return (
    <Svg
      accessibilityLabel="The Subject"
      height={props.height}
      width={props.height * aspectRatio}
      viewBox="0 0 96 56"
    >
      <ThemedRect
        x="2"
        y="2"
        width="92"
        height="52"
        rx="2"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        color={props.color}
        colorClassName={props.colorClassName}
      />
      <ThemedPath
        d="M12 14H48V22H34V42H26V22H12V14ZM62 14H84V21H64C62.3 21 61 22.3 61 24C61 25.7 62.3 27 64 27H77C82.5 27 86 30.5 86 35.5C86 40.5 82.5 44 77 44H54V36H76C77.7 36 79 34.7 79 33C79 31.3 77.7 30 76 30H63C57.5 30 54 26.5 54 22C54 17.5 57.5 14 62 14Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
      />
    </Svg>
  );
}
