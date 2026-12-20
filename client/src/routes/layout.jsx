import { Outlet } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { useMediaQuery } from "@uidotdev/usehooks";

import { useClickOutside } from "@/hooks/use-click-outside";
import { Sidebar } from "@/layouts/sidebar";
import { Header } from "@/layouts/header";
import Footer from "@/components/Footer";
import { cn } from "@/utils/cn";

const Layout = () => {
  const isDesktopDevice = useMediaQuery("(min-width: 768px)");
  const [collapsed, setCollapsed] = useState(!isDesktopDevice);
  const sidebarRef = useRef(null);

  useEffect(() => {
    setCollapsed(!isDesktopDevice);
  }, [isDesktopDevice]);

  useClickOutside([sidebarRef], () => {
    if (!isDesktopDevice && !collapsed) {
      setCollapsed(true);
    }
  });

  const handleNavigate = () => {
    if (!isDesktopDevice) {
      setCollapsed(true);
    }
  };

  return (
    <div className="min-h-screen bg-app text-ink">
      <div
        aria-hidden="true"
        className={cn(
          "fixed inset-0 z-40 bg-black/60 backdrop-blur-sm transition-opacity duration-300 md:hidden",
          !collapsed
            ? "pointer-events-auto opacity-100"
            : "pointer-events-none opacity-0",
        )}
      />

      <Sidebar
        ref={sidebarRef}
        collapsed={collapsed}
        onNavigate={handleNavigate}
      />

      <div
        className={cn(
          "flex min-h-screen flex-col transition-[margin] duration-300",
          collapsed ? "md:ml-[76px]" : "md:ml-[260px]",
        )}
      >
        <Header
          collapsed={collapsed}
          setCollapsed={setCollapsed}
        />
        <main className="flex-1 p-4 sm:p-6 lg:p-8">
          <div className="mx-auto w-full max-w-7xl">
            <Outlet />
          </div>
        </main>
        <Footer />
      </div>
    </div>
  );
};

export default Layout;
