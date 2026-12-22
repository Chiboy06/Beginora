import { Alert } from "react-native";
import * as Notifications from "expo-notifications";
import { tr } from "./tr";

// Asks once; explains when Android will not ask again.
export async function askNotifications(): Promise<boolean> {
  let p = await Notifications.getPermissionsAsync();
  if (!p.granted && p.canAskAgain !== false) p = await Notifications.requestPermissionsAsync();
  if (!p.granted) Alert.alert(tr("Notifications are off", "Le notifiche sono disattivate"), tr("Allow them for Beginora in your phone's settings, then try again.", "Attivale per Beginora nelle impostazioni del telefono, poi riprova."));
  return p.granted;
}
