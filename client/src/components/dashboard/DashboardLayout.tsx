import { useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { ConfigProvider } from "antd";
import { Sidebar } from "./Sidebar";
import { DashboardHeader } from "./DashboardHeader";
import { useTheme } from "@/contexts/ThemeContext";
import { getThemeVarsStyle, getAntdTheme } from "@/theme";

export function DashboardLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const { mode } = useTheme();
  const { pathname } = useLocation();
  const isAnalyticsDashboard = pathname === "/analytics";

  return (
    <ConfigProvider theme={getAntdTheme(mode)}>
      <div
        className={`${isAnalyticsDashboard ? "h-screen overflow-hidden" : "min-h-screen"} bg-background flex`}
        style={getThemeVarsStyle(mode)}
        data-theme={mode}
      >
        <Sidebar
          mobileOpen={mobileOpen}
          onMobileClose={() => setMobileOpen(false)}
          collapsed={sidebarCollapsed}
        />

        <div className={`flex-1 flex flex-col min-w-0 ${isAnalyticsDashboard ? "h-full min-h-0" : "min-h-screen"}`}>
          <DashboardHeader
            onMobileMenuOpen={() => setMobileOpen(true)}
            sidebarCollapsed={sidebarCollapsed}
            onToggleSidebar={() => setSidebarCollapsed((c) => !c)}
          />
          <main
            className={`flex-1 min-h-0 p-4 sm:p-6 ${
              isAnalyticsDashboard
                ? "overflow-y-auto xl:overflow-hidden xl:p-3"
                : "overflow-y-auto"
            }`}
          >
            <Outlet />
          </main>
        </div>
      </div>
    </ConfigProvider>
  );
}
