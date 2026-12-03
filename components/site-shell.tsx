"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Bookmark, Heart, House, Mail, Menu, X } from "lucide-react";
import { AccountControl } from "@/components/account-control";
export function Header({ authEnabled = false, supportUsEnabled = false }: { authEnabled?: boolean; supportUsEnabled?: boolean }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const navigationRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => setMenuOpen(false), [pathname]);
  useEffect(() => {
    if (!menuOpen) return;
    function closeOnOutside(event: PointerEvent) {
      if (event.target instanceof Node && !navigationRef.current?.contains(event.target) && !menuButtonRef.current?.contains(event.target)) setMenuOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setMenuOpen(false);
      menuButtonRef.current?.focus();
    }
    document.addEventListener("pointerdown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [menuOpen]);
  return <header className="site-header wrap"><Link className="wordmark" href="/" aria-label="WERKS home"><Image className="wordmark-image" src="/images/werk-logo-cat.png" alt="WERKS" width={2172} height={724} priority/></Link><nav className="header-nav"><div ref={navigationRef} id="site-navigation" className={`header-links${menuOpen ? " is-open" : ""}`}><Link className="saved-nav" href="/saved" aria-current={pathname === "/saved" ? "page" : undefined}><Bookmark size={17}/> Saved Posts</Link><Link href="/about" aria-current={pathname === "/about" ? "page" : undefined}>About</Link></div>{supportUsEnabled && <Link className="donate-nav" href="/donate" aria-current={pathname === "/donate" ? "page" : undefined}><Heart size={14}/> Support Us</Link>}<AccountControl enabled={authEnabled} className="header-account"/><button ref={menuButtonRef} className="menu-toggle" type="button" aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"} aria-expanded={menuOpen} aria-controls="site-navigation" onClick={() => setMenuOpen(open => !open)}>{menuOpen ? <X size={20}/> : <Menu size={20}/>}</button></nav></header>;
}
export function Footer() { const pathname = usePathname(); return <footer className={`footer wrap${pathname === "/" ? " footer-homepage" : ""}`}><nav className="footer-links footer-menu" aria-label="Footer"><Link href="/about">About</Link><Link href="/privacy">Privacy</Link><Link href="/disclaimer">Disclaimer</Link><Link href="/terms-of-service">Terms of Service</Link><Link href="/community-guidelines">Community Guidelines</Link><Link className="footer-contact-link" href="/contact">Contact</Link></nav><small>© 2026 WERKS Indonesia</small></footer>; }
export function BottomNavigation() {
  const pathname = usePathname();
  return <nav className="mobile-bottom-nav" aria-label="Quick navigation">
    <Link href="/" aria-current={pathname === "/" ? "page" : undefined}><House size={18}/><span>Home</span></Link>
    <Link href="/saved" aria-current={pathname === "/saved" ? "page" : undefined}><Bookmark size={18}/><span>Saved Posts</span></Link>
    <Link href="/contact" aria-current={pathname === "/contact" ? "page" : undefined}><Mail size={18}/><span>Contact</span></Link>
  </nav>;
}
