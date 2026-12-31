import { Button } from "@/design-system/components/Button";
import { useLocation, useNavigate } from "react-router-dom";
import { Activity, Layers, Search, Bell, Box, FileText, History, Image, Network } from "lucide-react";
import { cn } from "@/lib/utils";

const navItems = [
  { path: "/", icon: Box, label: "Containers" },
  { path: "/search", icon: Search, label: "Logs" },
  { path: "/infrastructure", icon: Layers, label: "Hosts" },
  { path: "/stats", icon: Activity, label: "Stats" },
  { path: "/images", icon: Image, label: "Images" },
  { path: "/networks", icon: Network, label: "Networks" },
  { path: "/scan-history", icon: History, label: "Scans" },
  { path: "/sbom-history", icon: FileText, label: "SBOMs" },
  { path: "/alerts", icon: Bell, label: "Alerts" },
];

const BottomNav = () => {
  const location = useLocation();
  const navigate = useNavigate();

  return (
    <nav className="bottom-nav fixed bottom-0 left-0 right-0 z-50 bg-surface-background-primary border-t pt-3 safe-area-bottom">
      <div className="overflow-x-auto px-2">
        <div className="flex min-w-max items-center gap-1 px-2">
        {navItems.map((item) => {
          const isActive = location.pathname === item.path;
          return (
            <Button appearance="ghost"
              key={item.path}
              aria-current={isActive ? "page" : undefined}
              onClick={() => navigate(item.path)}
              className={cn(
                "flex h-12 min-w-[60px] flex-col items-center gap-0.5 rounded-lg px-3 py-1.5 transition-colors",
                isActive
                  ? "text-action-primary-background bg-action-primary-background/10"
                  : "text-content-subtle hover:text-content-primary"
              )}
            >
              <item.icon className="h-5 w-5 shrink-0" />
              <span className="text-[10px] font-medium">{item.label}</span>
            </Button>
          );
        })}
        </div>
      </div>
    </nav>
  );
};

export default BottomNav;
