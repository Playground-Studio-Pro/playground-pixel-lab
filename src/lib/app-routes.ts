/**
 * Links between Pixel Lab and Pixel Pocket. The packaged desktop app serves the static export from
 * app://pixellab/, where a page is its .html file; the web and dev servers use clean paths.
 */
export type AppPage = "lab" | "pocket";

export function appRoute(page: AppPage, protocol: string = typeof location === "undefined" ? "http:" : location.protocol): string {
  const packaged = protocol === "app:";
  if (page === "pocket") return packaged ? "/pocket.html" : "/pocket";
  return packaged ? "/index.html" : "/";
}
