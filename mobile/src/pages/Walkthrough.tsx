import { useMemo, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Activity,
  Bell,
  ChevronLeft,
  ChevronRight,
  Images,
  Server,
  Shield,
  TerminalSquare,
} from "lucide-react";

import { Button } from "@/design-system/components/Button";
import { ProgressBar } from "@/design-system/components/ProgressBar";
import { useOnboarding } from "@/hooks/use-onboarding";

async function triggerHaptic(style: "light" | "medium" | "success") {
  if (!Capacitor.isNativePlatform()) return;

  try {
    const { Haptics, ImpactStyle, NotificationType } = await import("@capacitor/haptics");
    if (style === "success") {
      await Haptics.notification({ type: NotificationType.Success });
      return;
    }

    await Haptics.impact({
      style: style === "light" ? ImpactStyle.Light : ImpactStyle.Medium,
    });
  } catch {
    // Non-blocking mobile enhancement.
  }
}

const steps = [
  {
    title: "Welcome to VPS Monitor",
    description: "Use the mobile app to keep tabs on your Docker hosts without needing the full desktop UI.",
    icon: Server,
    bullets: [
      "Connect with full auth or URL-only mode",
      "See server health and container state at a glance",
      "Designed for quick mobile-first operations",
    ],
  },
  {
    title: "Watch your containers",
    description: "The dashboard and stats page give you fast visibility into what is running and what needs attention.",
    icon: Activity,
    bullets: [
      "Search and filter containers by state",
      "Open the live stats page for running containers",
      "Spot read-only mode before attempting changes",
    ],
  },
  {
    title: "Investigate and recover faster",
    description: "Each container detail page brings together the tools you need for day-to-day debugging and control.",
    icon: TerminalSquare,
    bullets: [
      "Inspect parsed logs with search and pause/resume",
      "View live resource usage for running containers",
      "Use terminal and env management when the backend allows it",
    ],
  },
  {
    title: "Manage images, networks, and alerts",
    description: "Core operational views are available from the bottom navigation and stay optimized for small screens.",
    icon: Images,
    bullets: [
      "Pull and remove images with host-aware actions",
      "Inspect Docker networks and linked containers",
      "Review alerts, config, and acknowledgements in one place",
    ],
  },
  {
    title: "Security and safety",
    description: "The app follows backend auth and read-only constraints so mobile actions stay aligned with server policy.",
    icon: Shield,
    bullets: [
      "Bearer auth is used when backend auth is enabled",
      "Read-only mode disables mutating operations and terminal access",
      "You can replay this walkthrough later from the header menu or About page",
    ],
  },
] as const;

const Walkthrough = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { completeWalkthrough } = useOnboarding();
  const [stepIndex, setStepIndex] = useState(0);

  const currentStep = steps[stepIndex];
  const progress = useMemo(() => ((stepIndex + 1) / steps.length) * 100, [stepIndex]);
  const returnPath = (location.state as { from?: string } | null)?.from || "/";

  const finish = () => {
    void completeWalkthrough();
    void triggerHaptic("success");
    navigate(returnPath, { replace: true });
  };

  const handleAdvance = () => {
    if (stepIndex === steps.length - 1) {
      finish();
      return;
    }

    void triggerHaptic("light");
    setStepIndex((current) => current + 1);
  };

  const handleBack = () => {
    if (stepIndex === 0) return;
    void triggerHaptic("light");
    setStepIndex((current) => current - 1);
  };

  return (
    <div className="pt-4 px-4 max-w-2xl mx-auto">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div>
          <h1 className="text-xl font-bold">Walkthrough</h1>
          <p className="text-xs text-content-subtle mt-1">
            Step {stepIndex + 1} of {steps.length}
          </p>
        </div>
        <Button appearance="ghost" size="default" onClick={finish}>
          Skip
        </Button>
      </div>

      <ProgressBar aria-label="Progress" valueLabel={false} value={progress} className="h-2 mb-6" />

      <div className="glass-panel rounded-2xl p-6 animate-fade-in">
        <div className="w-14 h-14 rounded-2xl bg-action-primary-background/10 flex items-center justify-center mb-4">
          <currentStep.icon className="h-7 w-7 text-action-primary-background" />
        </div>

        <h2 className="text-2xl font-bold tracking-tight mb-2">{currentStep.title}</h2>
        <p className="text-sm text-content-subtle leading-6 mb-5">{currentStep.description}</p>

        <div className="space-y-3">
          {currentStep.bullets.map((bullet) => (
            <div key={bullet} className="flex items-start gap-3 rounded-xl bg-surface-background-subtle/50 px-4 py-3">
              <Bell className="h-4 w-4 text-action-primary-background shrink-0 mt-0.5" />
              <p className="text-sm text-content-primary">{bullet}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="sticky bottom-0 flex items-center justify-between gap-3 bg-surface-canvas py-3 safe-area-bottom mt-3">
        <Button
          appearance="secondary"
          className="gap-2"
          onClick={handleBack}
          disabled={stepIndex === 0}
        >
          <ChevronLeft className="h-4 w-4" />
          Back
        </Button>
        <Button className="gap-2" onClick={handleAdvance}>
          {stepIndex === steps.length - 1 ? "Get started" : "Next"}
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
};

export default Walkthrough;
