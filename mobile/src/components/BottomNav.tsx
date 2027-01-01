import { Link, useLocation } from "react-router-dom";
import { Activity, Layers, Search, Bell, Box, FileText, History, Image, Network } from "lucide-react";
import { MobileNav, NavItem } from "@/design-system/components/Nav";

const destinations = [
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

export default function BottomNav() {
  const { pathname } = useLocation();
  const section = pathname.startsWith("/container/") ? "/"
    : pathname.startsWith("/network/") ? "/networks" : pathname;
  const current = destinations.find((item) => item.path === section);
  const shortcuts = destinations.filter(({ path }) =>
    ["/", "/search", "/alerts"].includes(path) && path !== section
  );

  return (
    <MobileNav
      aria-label="Main navigation"
      section={current?.label ?? (pathname === "/settings" ? "Settings" : "About")}
      sectionIcon={current?.icon}
      className="bottom-nav"
      utilities={shortcuts.map(({ path, icon, label }) => (
        <NavItem key={path} startIcon={icon} aria-label={label} render={<Link to={path} />} />
      ))}
    >
      {destinations.map(({ path, icon, label }) => (
        <NavItem key={path} selected={section === path} startIcon={icon} render={<Link to={path} />}>
          {label}
        </NavItem>
      ))}
    </MobileNav>
  );
}
