import { useGT } from "gt-react-native";
import { View } from "react-native";

import { AppBar } from "../../components/ui/AppBar";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import { SwarmDashboard } from "../../screens/SwarmDashboard";

export function SwarmRouteScreen() {
  const gt = useGT();

  return (
    <View className="flex-1 bg-background">
      <AppBar title={gt("Swarm")} />
      <ScreenScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        className="flex-1"
        contentContainerClassName="p-4"
      >
        <SwarmDashboard />
      </ScreenScrollView>
    </View>
  );
}
