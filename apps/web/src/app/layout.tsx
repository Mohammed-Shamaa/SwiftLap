import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SwiftLab Studio",
  description: "Write SwiftUI and see your interface update in the browser.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
