"use client";

import Link from "next/link";
import { Menu, X } from "lucide-react";
import { useState, useEffect, useRef } from "react";
import { usePostHog } from "posthog-js/react";
import { cn } from "@/lib/utils";

const NAV_LINKS = [
  { label: "Features", href: "#features" },
  { label: "How it Works", href: "#how-it-works" },
  { label: "Connect", href: "/connect" },
  { label: "Docs", href: "/docs" },
  { label: "Privacy", href: "/privacy" },
];

export function Navigation() {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const posthog = usePostHog();

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 20);
    };
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return (
    <nav
      className={cn(
        "fixed top-0 left-0 right-0 z-50 transition-all duration-200 border-b",
        scrolled
          ? "bg-black/85 backdrop-blur-md border-[#202020] py-2"
          : "bg-black/50 backdrop-blur-sm border-transparent py-3"
      )}
    >
      <div
        ref={menuRef}
        className="container mx-auto flex h-12 items-center justify-between px-4 md:px-6 relative"
      >
        <Link
          href="/"
          className="flex items-center gap-2 text-[20px] font-semibold tracking-[-0.02em] text-white"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 100 100"
            fill="none"
            aria-hidden="true"
          >
            <polygon
              points="10,84 41,16 44.5,31 24.5,74 75.5,74 55.5,31 59,16 90,84"
              fill="#f84f3e"
            />
          </svg>
          <span>Volc</span>
        </Link>

        <div className="hidden md:flex items-center gap-7">
          {NAV_LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="text-[13px] font-medium text-[#888888] hover:text-white transition-colors"
            >
              {item.label}
            </Link>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <a
            href="https://apps.apple.com/gb/app/volc/id6751469055"
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => posthog.capture("cta_click", { location: "nav" })}
            className="inline-flex items-center justify-center rounded-[8px] bg-[#f84f3e] hover:bg-[#f84f3e]/90 text-white text-[13px] font-semibold px-4 py-2 transition-colors"
          >
            Download App
          </a>

          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-expanded={menuOpen}
            aria-label="Toggle menu"
            className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded-[8px] bg-[#0c0c0c] border border-[#202020] text-white hover:border-[#2e2e2e] transition-colors cursor-pointer"
          >
            {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>

        {menuOpen && (
          <div
            role="menu"
            className="md:hidden absolute top-[calc(100%+8px)] right-4 w-56 bg-[#0c0c0c] border border-[#2e2e2e] rounded-[10px] p-1.5 flex flex-col gap-0.5 shadow-[0_12px_28px_rgba(0,0,0,0.75)] z-50"
          >
            {NAV_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                role="menuitem"
                onClick={() => setMenuOpen(false)}
                className="px-3 py-2 rounded-[6px] text-[13px] font-medium text-[#888888] hover:text-white hover:bg-[#191919] transition-colors"
              >
                {item.label}
              </Link>
            ))}
          </div>
        )}
      </div>
    </nav>
  );
}
