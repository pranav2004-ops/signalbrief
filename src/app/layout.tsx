import type { Metadata } from "next";
import "./globals.css";
import { SignalBriefProvider } from "@/lib/ui-context";
import { AppShell } from "@/components/AppShell";

export const metadata: Metadata = {
  title: "SignalBrief — Evidence-Backed Industry Intelligence",
  description: "Less noise. Earlier signals. Better decisions.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <SignalBriefProvider>
          <AppShell>{children}</AppShell>
        </SignalBriefProvider>
      </body>
    </html>
  );
}
