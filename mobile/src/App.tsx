import { useEffect } from "react";
import { Loader2 } from "lucide-react";
import { Toast } from "@/design-system/components/Toast";
import { notificationManager } from "@/lib/notifications";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { AuthProvider, useAuth } from "@/contexts/auth-context";
import { ThemeProvider } from "@/contexts/theme-context";
import ErrorBoundary from "@/components/ErrorBoundary";
import AppHeader from "@/components/AppHeader";
import BottomNav from "@/components/BottomNav";
import { useAppLifecycle } from "@/hooks/use-app-lifecycle";
import { useOnboarding } from "@/hooks/use-onboarding";
import LogSearch from "@/pages/LogSearch";
import Infrastructure from "@/pages/Infrastructure";
import About from "@/pages/About";
import Alerts from "@/pages/Alerts";
import ContainerDetail from "@/pages/ContainerDetail";
import Images from "@/pages/Images";
import Index from "@/pages/Index";
import Login from "@/pages/Login";
import NetworkDetail from "@/pages/NetworkDetail";
import Networks from "@/pages/Networks";
import NotFound from "@/pages/NotFound";
import ScanHistory from "@/pages/ScanHistory";
import SbomHistory from "@/pages/SbomHistory";
import Settings from "@/pages/Settings";
import Stats from "@/pages/Stats";
import Walkthrough from "@/pages/Walkthrough";
import { initPushNotifications, unregisterPushNotifications } from "@/lib/push-notifications";
import { logStartupEvent, markStartupUiReady } from "@/lib/startup-diagnostics";

const queryClient = new QueryClient();

function BootScreen({ title, message }: { title: string; message: string }) {
  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-8 bg-surface-canvas">
      <div className="w-full max-w-sm rounded-3xl border border-surface-border/60 bg-surface-background-primary/90 px-6 py-8 text-center shadow-sm">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-action-primary-background/10">
          <Loader2 className="h-5 w-5 animate-spin text-action-primary-background" />
        </div>
        <h1 className="text-lg font-semibold">{title}</h1>
        <p className="mt-2 text-sm text-content-subtle">{message}</p>
      </div>
    </div>
  );
}

function AppLifecycle() {
  useAppLifecycle();
  return null;
}

function StartupReadyReporter() {
  useEffect(() => {
    markStartupUiReady();
  }, []);

  return null;
}

function PushNotificationInit() {
  const { isAuthenticated, isLoading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (isLoading) return;
    if (isAuthenticated) {
      void initPushNotifications((path) => navigate(path)).catch(() => {
        void unregisterPushNotifications();
        console.error("Push notification setup failed");
      });
    } else {
      void unregisterPushNotifications();
    }
  }, [isAuthenticated, isLoading, navigate]);

  return null;
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  const { isReady, isCompleted } = useOnboarding();
  const location = useLocation();
  const authHydrated = !isLoading;
  const onboardingHydrated = isReady;

  let target = "protected-content";
  if (!authHydrated) {
    target = "boot";
  } else if (!onboardingHydrated) {
    target = "boot";
  } else if (!isAuthenticated) {
    target = "/login";
  } else if (!isCompleted && location.pathname !== "/walkthrough") {
    target = "/walkthrough";
  }

  useEffect(() => {
    logStartupEvent("protected-route", {
      pathname: location.pathname,
      search: location.search,
      authHydrated,
      onboardingHydrated,
      isAuthenticated,
      isCompleted,
      target,
    });
  }, [
    authHydrated,
    onboardingHydrated,
    isAuthenticated,
    isCompleted,
    location.pathname,
    location.search,
    target,
  ]);

  if (!authHydrated) {
    return (
      <BootScreen
        title="Starting VPS Monitor"
        message="Checking your saved session before the first screen renders."
      />
    );
  }

  if (!onboardingHydrated) {
    return (
      <BootScreen
        title="Preparing your dashboard"
        message="Loading walkthrough state and startup preferences."
      />
    );
  }

  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (!isCompleted && location.pathname !== "/walkthrough") {
    const from = `${location.pathname}${location.search}`;
    return <Navigate to="/walkthrough" replace state={{ from }} />;
  }

  return (
    <div className="min-h-screen bg-surface-canvas">
      <AppHeader />
      <main className="app-main-shell content-bottom-offset w-full">{children}</main>
      {location.pathname !== "/walkthrough" && <BottomNav />}
    </div>
  );
}

function PublicRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  const authHydrated = !isLoading;
  const location = useLocation();
  const target = !authHydrated ? "boot" : isAuthenticated ? "/" : "public-content";

  useEffect(() => {
    logStartupEvent("public-route", {
      pathname: location.pathname,
      search: location.search,
      authHydrated,
      isAuthenticated,
      target,
    });
  }, [authHydrated, isAuthenticated, location.pathname, location.search, target]);

  if (!authHydrated) {
    return (
      <BootScreen
        title="Starting VPS Monitor"
        message="Checking your saved session before the login screen renders."
      />
    );
  }

  if (isAuthenticated) return <Navigate to="/" replace />;
  return <>{children}</>;
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <AuthProvider>
        <Toast.Provider toastManager={notificationManager}>
          <ErrorBoundary>
            <AppLifecycle />
            <Toast.Viewport />
            <BrowserRouter>
              <StartupReadyReporter />
              <PushNotificationInit />
              <Routes>
                <Route path="/login" element={<PublicRoute><Login /></PublicRoute>} />
                <Route path="/" element={<ProtectedRoute><Index /></ProtectedRoute>} />
                <Route path="/search" element={<ProtectedRoute><LogSearch /></ProtectedRoute>} />
                <Route path="/infrastructure" element={<ProtectedRoute><Infrastructure /></ProtectedRoute>} />
                <Route path="/stats" element={<ProtectedRoute><Stats /></ProtectedRoute>} />
                <Route path="/walkthrough" element={<ProtectedRoute><Walkthrough /></ProtectedRoute>} />
                <Route path="/about" element={<ProtectedRoute><About /></ProtectedRoute>} />
                <Route path="/settings" element={<ProtectedRoute><Settings /></ProtectedRoute>} />
                <Route path="/container/:id" element={<ProtectedRoute><ContainerDetail /></ProtectedRoute>} />
                <Route path="/images" element={<ProtectedRoute><Images /></ProtectedRoute>} />
                <Route path="/networks" element={<ProtectedRoute><Networks /></ProtectedRoute>} />
                <Route path="/network/:id" element={<ProtectedRoute><NetworkDetail /></ProtectedRoute>} />
                <Route path="/scan-history" element={<ProtectedRoute><ScanHistory /></ProtectedRoute>} />
                <Route path="/sbom-history" element={<ProtectedRoute><SbomHistory /></ProtectedRoute>} />
                <Route path="/alerts" element={<ProtectedRoute><Alerts /></ProtectedRoute>} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </BrowserRouter>
          </ErrorBoundary>
        </Toast.Provider>
      </AuthProvider>
    </ThemeProvider>
  </QueryClientProvider>
);

export default App;
