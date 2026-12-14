/**
 * Supplies the global app shell, metadata, and theme; it renders no biometric
 * data and leaves all camera permissions and processing to the local client.
 */
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "NeuroPulse Lab — On-Device rPPG Vagal Tone & Cognitive Load Monitor",
  description:
    "100% browser-based contactless optical biosensing using MediaPipe Face Landmarker, POS rPPG signal processing, and TensorFlow.js cognitive state inference.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="dark h-full antialiased">
      <body className="min-h-full bg-[#0B0F17] text-slate-100 font-sans selection:bg-emerald-500/30 selection:text-emerald-200">
        {children}
      </body>
    </html>
  );
}
