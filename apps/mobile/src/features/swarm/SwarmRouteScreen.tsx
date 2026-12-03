import { useGT } from "gt-react-native";
import { View } from "react-native";

import { AppBar } from "../../components/ui/AppBar";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import { useSwarm } from "../../hooks/useSwarm";
import { SwarmDashboard } from "../../screens/SwarmDashboard";

export function SwarmRouteScreen() {
  const gt = useGT();
  const swarm = useSwarm();

  return (
    <View className="flex-1 bg-background">
      <AppBar title={gt("Swarm")} />
      <ScreenScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        className="flex-1"
        contentContainerClassName="p-4"
      >
        <SwarmDashboard swarm={swarm} />
      </ScreenScrollView>
    </View>
  );
}
