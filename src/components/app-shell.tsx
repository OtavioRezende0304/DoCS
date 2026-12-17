"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Suspense } from "react";

const navigationItems = [
  { href: "/", icon: "▦", label: "Painel" },
  { href: "/veiculos", icon: "▰", label: "Veículos" },
  { href: "/documentos", icon: "▤", label: "Documentos" },
  { href: "/motoristas", icon: "♟", label: "Motoristas" },
  { href: "/configuracoes", icon: "⚙", label: "Configurações" },
];

function isActivePath(pathname: string, href: string) {
  return href === "/"
    ? pathname === href
    : pathname === href || pathname.startsWith(`${href}/`);
}

function AppShellContent({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">V</span> Vencimentos</div>
        <nav aria-label="Navegação principal">
          {navigationItems.map((item) => {
            const active = isActivePath(pathname, item.href);
            return (
              <Link
                key={item.href}
                className={`nav-link${active ? " active" : ""}`}
                href={item.href}
                aria-current={active ? "page" : undefined}
              >
                {item.icon} <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </aside>
      {children}
      <nav className="mobile-nav" aria-label="Navegação principal">
        {navigationItems.map((item) => {
          const active = isActivePath(pathname, item.href);
          return (
            <Link
              key={item.href}
              className={active ? "active" : ""}
              href={item.href}
              aria-current={active ? "page" : undefined}
            >
              {item.icon}<br />{item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="shell">
          <aside className="sidebar">
            <div className="brand"><span className="brand-mark">V</span> Vencimentos</div>
            <nav aria-label="Navegação principal">
              {navigationItems.map((item) => (
                <Link key={item.href} className="nav-link" href={item.href}>
                  {item.icon} <span>{item.label}</span>
                </Link>
              ))}
            </nav>
          </aside>
          {children}
        </div>
      }
    >
      <AppShellContent>{children}</AppShellContent>
    </Suspense>
  );
}
