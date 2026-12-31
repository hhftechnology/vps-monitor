import { Capacitor } from "@capacitor/core";
import { CodeXml, Info, LifeBuoy, PlayCircle, Smartphone } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { Button } from "@/design-system/components/Button";

const supportLinks = [
  {
    label: "GitHub repository",
    href: "https://github.com/hhftechnology/vps-monitor",
    icon: CodeXml,
  },
  {
    label: "Support issues",
    href: "https://github.com/hhftechnology/vps-monitor/issues",
    icon: LifeBuoy,
  },
] as const;

const appFacts = [
  "Mobile-first dashboard for Docker monitoring and control",
  "Live stats, logs, alerts, images, and networks",
  "Walkthrough replay available any time from this page or the header menu",
] as const;

const About = () => {
  const navigate = useNavigate();

  return (
    <div className="pt-4 px-4 max-w-2xl mx-auto space-y-4">
      <div>
        <h1 className="text-xl font-bold">About VPS Monitor</h1>
        <p className="text-sm text-content-subtle mt-1">
          App information, quick help, and support links for the mobile client.
        </p>
      </div>

      <div className="glass-panel rounded-2xl p-5">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-action-primary-background/10 flex items-center justify-center">
            <Info className="h-5 w-5 text-action-primary-background" />
          </div>
          <div>
            <p className="font-semibold">VPS Monitor Mobile</p>
            <p className="text-xs text-content-subtle">Version {__APP_VERSION__}</p>
          </div>
        </div>

        <p className="text-sm text-content-subtle leading-6 mb-4">
          VPS Monitor helps you inspect Docker hosts from a compact mobile UI without losing access to core operational workflows.
        </p>

        <div className="space-y-3">
          {appFacts.map((fact) => (
            <div key={fact} className="rounded-xl bg-surface-background-subtle/50 px-4 py-3 text-sm">
              {fact}
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="glass-panel rounded-2xl p-4">
          <p className="text-xs text-content-subtle mb-1">Platform</p>
          <div className="flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-action-primary-background" />
            <p className="font-medium capitalize">{Capacitor.getPlatform()}</p>
          </div>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <p className="text-xs text-content-subtle mb-1">Build timestamp</p>
          <p className="font-medium text-sm">{new Date(__APP_BUILD_TIME__).toLocaleString()}</p>
        </div>
      </div>

      <div className="glass-panel rounded-2xl p-5 space-y-3">
        <p className="font-semibold">Helpful actions</p>
        <Button className="w-full justify-start gap-2" onClick={() => navigate("/walkthrough") }>
          <PlayCircle className="h-4 w-4" />
          Replay walkthrough
        </Button>
        {supportLinks.map((link) => (
          <a
            key={link.href}
            href={link.href}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2 rounded-xl border px-4 py-3 text-sm transition-colors hover:bg-surface-background-emphasized"
          >
            <link.icon className="h-4 w-4 text-action-primary-background" />
            {link.label}
          </a>
        ))}
      </div>
    </div>
  );
};

export default About;
