/**
 * Supplies the global app shell, metadata, and theme; it renders no biometric
 * data and leaves all camera permissions and processing to the local client.
 */
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "NeuroPulse — A Local Study & Wellness Companion",
  description:
    "A browser-local study companion for wellness check-ins, focused study blocks, and gentle break reminders.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full bg-[#f4efe5] font-sans text-[#29251f] selection:bg-emerald-200 selection:text-emerald-950">
        {children}
      </body>
    </html>
  );
}
