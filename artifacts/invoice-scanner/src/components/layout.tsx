import { useState } from "react";
import { Link, useLocation } from "wouter";
import { cn } from "@/lib/utils";
import { LayoutDashboard, Receipt, FolderOpen, FileText, Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";

const NAV_ITEMS = [
  { href: "/", label: "المشاريع", labelEn: "Projects", icon: FolderOpen },
  { href: "/dashboard", label: "لوحة التحكم", labelEn: "Dashboard", icon: LayoutDashboard },
  { href: "/invoices", label: "كل الفواتير", labelEn: "All Invoices", icon: Receipt },
];

export function Layout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const [isOpen, setIsOpen] = useState(false);

  const NavLinks = () => (
    <>
      {NAV_ITEMS.map((item) => {
        const isActive =
          location === item.href ||
          (item.href !== "/" && location.startsWith(item.href)) ||
          (item.href === "/" && (location === "/" || location.startsWith("/projects")));
        return (
          <Link key={item.href} href={item.href} onClick={() => setIsOpen(false)}>
            <div
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-all cursor-pointer",
                isActive
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
              )}
            >
              <item.icon className="h-4 w-4" />
              {item.label}
            </div>
          </Link>
        );
      })}
    </>
  );

  return (
    <div className="flex min-h-[100dvh] w-full bg-muted/40">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 flex-col border-r bg-card md:flex">
        <div className="flex h-14 items-center border-b px-4 lg:h-[60px] lg:px-6">
          <Link href="/">
            <div className="flex items-center gap-2 font-semibold text-primary cursor-pointer">
              <FileText className="h-5 w-5" />
              <span className="text-base">InvoiceAI</span>
            </div>
          </Link>
        </div>
        <div className="flex-1 overflow-auto py-3">
          <nav className="grid items-start px-2 text-sm font-medium lg:px-3 gap-0.5">
            <NavLinks />
          </nav>
        </div>
      </aside>

      {/* Mobile Header */}
      <div className="flex flex-col flex-1 w-full max-w-full overflow-hidden">
        <header className="flex h-14 items-center gap-4 border-b bg-card px-4 lg:h-[60px] lg:px-6 md:hidden">
          <Sheet open={isOpen} onOpenChange={setIsOpen}>
            <SheetTrigger asChild>
              <Button variant="outline" size="icon" className="shrink-0" data-testid="button-mobile-menu">
                <Menu className="h-5 w-5" />
                <span className="sr-only">Toggle navigation</span>
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="flex flex-col w-56">
              <div className="flex h-14 items-center border-b px-4">
                <Link href="/" onClick={() => setIsOpen(false)}>
                  <div className="flex items-center gap-2 font-semibold text-primary cursor-pointer">
                    <FileText className="h-5 w-5" />
                    <span>InvoiceAI</span>
                  </div>
                </Link>
              </div>
              <nav className="grid gap-1 p-3 text-sm font-medium">
                <NavLinks />
              </nav>
            </SheetContent>
          </Sheet>
          <div className="flex items-center gap-2 font-semibold text-primary">
            <FileText className="h-5 w-5" />
            <span>InvoiceAI</span>
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-1 overflow-y-auto p-4 md:p-6 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
