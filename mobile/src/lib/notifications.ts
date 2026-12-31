import { Toast } from "@base-ui/react/toast";
import type { ToastType } from "@/design-system/components/Toast";

export const notificationManager = Toast.createToastManager();
function message(type: ToastType) {
  return (title: string, detail?: { description?: string }) =>
    notificationManager.add({
      type,
      title,
      description: detail?.description,
      timeout: type === "danger" ? 0 : 5000,
    });
}

export const toast = {
  success: message("success"),
  error: message("danger"),
  info: message("default"),
  warning: message("default"),
};
