"use client";

import dynamic from "next/dynamic";

// Pocket uses IndexedDB and canvas, which only exist in the browser.
const PocketApp = dynamic(() => import("./pocket-app").then((m) => m.PocketApp), {
  ssr: false,
  loading: () => <div className="pocket" aria-busy="true" />,
});

export function PocketLoader() {
  return <PocketApp />;
}
