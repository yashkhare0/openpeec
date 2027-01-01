import { ThemeProvider } from "./components/ThemeProvider";
import { TooltipProvider } from "./components/ui/tooltip";
import { Toaster } from "./components/ui/sonner";
import { lazy, Suspense } from "react";

const GrowthPage = lazy(() => import("./components/growth/GrowthPage"));
const MonitoringDashboard = lazy(async () => ({
  default: (await import("./components/dashboard/MonitoringDashboard"))
    .MonitoringDashboard,
}));

export default function App() {
  return (
    <ThemeProvider defaultTheme="system" storageKey="vite-ui-theme">
      <TooltipProvider>
        <Suspense
          fallback={
            <div role="status" className="p-6">
              Loading OpenPeec…
            </div>
          }
        >
          {new URLSearchParams(location.search).get("page") === "growth" ? (
            <GrowthPage />
          ) : (
            <MonitoringDashboard />
          )}
        </Suspense>
      </TooltipProvider>
      <Toaster />
    </ThemeProvider>
  );
}
