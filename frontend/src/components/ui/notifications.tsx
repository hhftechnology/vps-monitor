import { Toast } from "@/design-system/components/Toast";
import { notificationManager } from "@/lib/notifications";

export function Toaster() {
  return <Toast.Provider toastManager={notificationManager}><Toast.Viewport /></Toast.Provider>;
}
