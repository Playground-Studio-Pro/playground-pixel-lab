import { BRAND_DATA_VERSION, BRAND_MODULE_ID, DEFAULT_BRAND, parseBrandKit } from "@/engines/content/brand";
import { readModuleData, writeModuleData } from "@/modules/module-data";
import { useApp } from "@/state/store";
import { useBrand } from "./brand-store";

/**
 * Keeps the brand store and the open project's `modules["brand"]` in step, as `saved-content.ts` does for
 * looks. Opening, importing, undo and redo load the project's kit (or the defaults) without editing the
 * project; a change in the store is a normal, autosaved and undoable edit. Typing in a name or dragging a
 * colour is one undo step per field. Editor code only.
 */
let bound = false;

export function bindBrandKit(): void {
  if (bound) return;
  bound = true;
  let busy = false;

  const loadProject = () => {
    const { project } = useApp.getState();
    const kit = (project && readModuleData(project, BRAND_MODULE_ID, parseBrandKit)) ?? DEFAULT_BRAND;
    busy = true;
    try {
      useBrand.getState().load(kit);
    } finally {
      busy = false;
    }
  };

  useApp.subscribe((state, previous) => {
    if (busy || state.project === previous.project) return;
    if (state.project?.id !== previous.project?.id || state.project?.modules[BRAND_MODULE_ID] !== previous.project?.modules[BRAND_MODULE_ID]) loadProject();
  });

  useBrand.subscribe((state, previous) => {
    if (busy || state.kit === previous.kit || !useApp.getState().project) return;
    const [a, b] = [state.kit, previous.kit];
    const changed = (["name", "primary", "accent"] as const).filter((k) => a[k] !== b[k]);
    const coalesce = changed.length === 1 && a.logo === b.logo ? `${BRAND_MODULE_ID}:${changed[0]}` : undefined;
    busy = true;
    try {
      writeModuleData(BRAND_MODULE_ID, BRAND_DATA_VERSION, state.kit, coalesce);
    } finally {
      busy = false;
    }
  });

  loadProject();
}

bindBrandKit();
