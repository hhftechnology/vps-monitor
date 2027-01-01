import { navLayer } from "@/design-system/lib/layers";
import { BrandMark } from "@/components/BrandMark";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/auth-context";
import { useOnboarding } from "@/hooks/use-onboarding";
import { useTheme } from "@/contexts/theme-context";
import { Button } from "@/design-system/components/Button";
import {
  BookOpen,
  Info,
  LogOut,
  MoreVertical,
  Moon,
  Settings,
  Sun,
} from "lucide-react";
import { Menu } from "@/design-system/components/Menu";

const AppHeader = () => {
  const { logout } = useAuth();
  const queryClient = useQueryClient();
  const { isReady } = useOnboarding();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    queryClient.clear();
    navigate("/login");
  };

  return (
    <header className={`sticky top-0 ${navLayer} glass-panel border-b px-4 pb-3 safe-area-top`}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <BrandMark className="w-14" />
          <span className="font-semibold text-sm">VPS Monitor</span>
        </div>
        <Menu>
          <Menu.Trigger render={<Button appearance="ghost" size="large" className="size-10 px-0" aria-label="Open menu">
              <MoreVertical className="h-4 w-4" />
            </Button>} />
          <Menu.Popup align="end" className="w-56">
            <Menu.Item startIcon={Settings} onClick={() => navigate("/settings")}>
              Settings
            </Menu.Item>
            <Menu.Item startIcon={Info} onClick={() => navigate("/about")}>
              About Us
            </Menu.Item>
            <Menu.Item startIcon={BookOpen} onClick={() => navigate("/walkthrough")} disabled={!isReady}>
              Replay Walkthrough
            </Menu.Item>
            <Menu.Item startIcon={theme === "dark" ? Sun : Moon} onClick={toggleTheme}>
              {theme === "dark" ? "Use Light Theme" : "Use Dark Theme"}
            </Menu.Item>
            <Menu.Separator />
            <Menu.Item startIcon={LogOut} onClick={handleLogout}>
              Logout
            </Menu.Item>
          </Menu.Popup>
        </Menu>
      </div>
    </header>
  );
};

export default AppHeader;
