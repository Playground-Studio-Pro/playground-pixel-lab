import type { Metadata, Viewport } from "next";
import "./pocket.css";

export const metadata: Metadata = {
  title: "Pixel Pocket",
  description: "Test cards, calibration and branded build videos for LED walls, from your pocket.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
    { media: "(prefers-color-scheme: light)", color: "#f2f1ed" },
  ],
};

export default function PocketLayout({ children }: LayoutProps<"/pocket">) {
  return children;
}
