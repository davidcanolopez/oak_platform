import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SkipLink } from "@/components/ui/OakLink";
import "./globals.css";

export const metadata: Metadata = {
  title: "OAK — Base técnica inicial",
  description:
    "Plataforma de retos de trail y running en la Comunidad de Madrid. Design system accesible WCAG 2.2 AA.",
  icons: {
    icon: [{ url: "/brand/favicon.svg", type: "image/svg+xml" }],
  },
};

export interface RootLayoutProps {
  children: ReactNode;
}

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html lang="es">
      <body className="min-h-screen bg-[var(--oak-surface-canvas)] font-sans text-[var(--oak-text-primary)] antialiased">
        <SkipLink />
        {children}
      </body>
    </html>
  );
}
