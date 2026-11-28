import type { PixelLabModule } from "../contract";
import "./brand-saved";

/** The brand kit, a Content Studio tab. Its kit is applied by the test card and Wall Build, which read the brand store. */
export const brandModule: PixelLabModule = {
  id: "brand",
  name: "Brand",
  studio: "content",
  panel: () => import("./brand-panel"),
};
