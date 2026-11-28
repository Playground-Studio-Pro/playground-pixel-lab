# iOS (Pixel Pocket on iPhone)

Status: **spike.** The Capacitor shell is on `main` (PR #80); simulator fixes in `feature/pocket-ios-sim`. Proposal from the Pixel Pocket plan (kept outside the repo): the same web app, packaged for iOS with Capacitor.

## Result on the iPhone SE simulator (2026-11-28)

Xcode 27.2, iOS 27.2 runtime, *iPhone SE (3rd generation)* simulator (375 × 667 pt), Debug build, `main` at 318de69 plus the fixes below. Screenshots were sent to the Lead with the report; none are kept in the repo.

| Check | Result |
| --- | --- |
| Static export for Capacitor, web and Electron builds unchanged | **Works.** `npm run build:ios` exports `/`, `/output`, `/pocket` and `/_not-found` |
| Build with Xcode (Swift Package Manager, no CocoaPods) | **Works** after one fix (iOS 15 availability, below) |
| App loads in WKWebView | **Works.** First paint 2.8 s in the simulator. Projects persist across launches (IndexedDB) |
| `/pocket` renders | **Works** after the router fix below. Fits 375 pt |
| Guided flow makes a test card at the right size | **Works.** Screen A, 8 × 4 cabinets of 192 px, card 1536 × 768 inside OUT 1 1920 × 1080 |
| Save PNG via the share sheet, to Photos | **Works** after the shim fix below. Photos asks for add-only access with our text. The saved file is a PNG, 1920 × 1080 |
| MP4 export (WebCodecs `VideoEncoder` in WKWebView) | **Works** after the timestamp fix below. Wall Build video saved to Photos: H.264 High, 1536 × 768, 30 fps, 23 s, 3.4 MB |
| Test card on an HDMI / AirPlay second screen | **Not tested.** Compiles. Next: Simulator → I/O → External Displays, then a real adapter |

The simulator encodes with the Mac's VideoToolbox, so an iPhone SE device test is still needed for MP4 speed and memory.

### Fixes found on the simulator

1. **`/pocket` opened the home page.** Capacitor's default router serves `index.html` for any path without an extension (a single-page app). Next's static export writes `pocket.html`. `StaticExportRouter` in `PocketBridgeViewController.swift` serves `<path>.html` when it exists.
2. **Save PNG did nothing**, and iOS logged a failed attempt to open the `blob:` URL. The download shim was added in `webViewConfiguration(for:)`, but Capacitor swaps in its own `userContentController` after that call, so the script was dropped. It is now added in `capacitorDidLoad()`.
3. **MP4 export stopped with "Encoder reordered or dropped a frame."** A probe in the simulator's Safari (300 frames, 30 and 60 fps, realtime and quality) gets every frame back in order, but some timestamps come back 1 µs low: `4033332` for `4033333`. WebKit passes them through its own time base. `exportMp4` compared them exactly. The file's timing comes from the frame count, not from that value, so `src/modules/output/video-export.ts` now accepts a drift under half a frame. A reordered or dropped frame is off by a whole frame or more and is still rejected. Covered by a new test in `tests/output-video.test.ts`.
4. **Build error:** `UISceneSession.Role.windowExternalDisplayNonInteractive` is iOS 16+, and the target is iOS 15. `AppDelegate` checks the version, and `Info.plist` declares the iOS 15 role too.

### Seen, not fixed here (other lanes)

- The Pixel Lab home page is wider than 375 pt: the whole page scrolls sideways to reach *Pixel Pocket* and *Import project file*.
- The Pixel Lab workspace opens on launch when a project was last open there. It doesn't fit 375 pt (expected, it's the desktop UI). On the phone, the app should probably start on `/pocket`.

### Run it

```bash
npm ci
npm run build:ios
npm run open:ios
```
In Xcode, pick an *iPhone SE (3rd generation)* simulator and Run. Simulator builds don't need signing. iOS 27.2 doesn't ship an SE simulator; create one with `xcrun simctl create "iPhone SE (3rd generation)" com.apple.CoreSimulator.SimDeviceType.iPhone-SE-3rd-generation com.apple.CoreSimulator.SimRuntime.iOS-27-2`.

Swift Package Manager fetches Capacitor's iOS framework from `github.com/ionic-team/capacitor-swift-pm` at 8.6.3, pinned in `Package.resolved`, so the first build needs network.

## How it is built

- `scripts/ios/build-web.mjs` reuses Desktop's staging (`desktop/scripts/stage.mjs`, unchanged). The staging copies the app into `desktop/.staging/app` with a wrapper `next.config.ts` that adds `output: 'export'`, `cacheComponents: false`, `partialPrefetching: false` and `images.unoptimized` only when `PIXEL_LAB_STATIC=1`. So **the repo's `next.config.ts` is not changed**, and `npm run build` and the Electron build behave as before. The export is copied to `ios-web/` (gitignored).
- `npm run build:ios` = that export + `cap sync ios`, which copies `ios-web/` into `ios/App/App/public` (gitignored) and regenerates `ios/App/CapApp-SPM/Package.swift`.
- `capacitor.config.json`: app id `com.playgroundstudio.pixelpocket` (placeholder, the owner picks the final one before the App Store), name *Pixel Pocket*, black background, no content inset.
- Capacitor serves the files from `capacitor://localhost/`, a secure context, so WebCodecs, `crypto.subtle` and IndexedDB are available as in Safari. Absolute `/_next/...` paths resolve against that origin.
- The web app has no Capacitor import. Native features are reached through `window.Capacitor.Plugins`, injected by the native shell, so the web bundle is unchanged.

### Native files (`ios/App/App/`)

| File | What it does |
| --- | --- |
| `PocketBridgeViewController.swift` | Subclass of `CAPBridgeViewController`. Registers the two plugins below, serves `<page>.html` for clean paths (`StaticExportRouter`), and adds a user script that runs before the app. The app saves files with `<a download>` on a `blob:` URL, which WKWebView ignores; the script reroutes only those clicks to `PocketShare`. Other links behave as before. |
| `PocketSharePlugin.swift` | Writes the file to the app's temporary folder under its own name and opens the iOS share sheet: *Save Image* / *Save Video* (Photos), *Save to Files*, AirDrop. |
| `ExternalDisplay.swift` | External screen support, below. |
| `SceneDelegate.swift`, `AppDelegate.swift`, `Info.plist` | Use the subclass; route the external display scene; `NSPhotoLibraryAddUsageDescription` for Save to Photos. |

The file travels from the page to native code as base64 over the Capacitor bridge, which costs about 2.3× its size in memory for a moment. That's fine for PNGs and short clips. Long MP4s should move to a file written by native code (`@capacitor/filesystem`) instead; not needed for the spike.

## External display (HDMI / AirPlay)

Without any code, iOS **mirrors** the phone: the test card appears letterboxed and scaled, with the iPhone's UI around it. That is useless for a wall.

To show something else, the app has to put its own window on the external screen. On iOS 16+ that screen connects as its own scene with the role `UIWindowSceneSessionRoleExternalDisplayNonInteractive`. The prototype:

- declares that role in `Info.plist` and returns `ExternalDisplaySceneDelegate` for it in `AppDelegate`;
- puts a black window on that screen with one `UIImageView`, sized in points = pixels ÷ screen scale and with nearest-neighbour filtering, so **one image pixel lands on one screen pixel**. A card larger than the screen is cropped from the top-left, never scaled;
- exposes a plugin, `Capacitor.Plugins.ExternalDisplay`:
  - `status()` → `{ connected, widthPx, heightPx, scale, maxFps }`, from `UIScreen.currentMode`;
  - `show({ data })` with a base64 PNG → also returns the image's size, so the caller can check it matches;
  - `clear()`;
  - a `change` event when a screen connects or disconnects.

About 150 lines of Swift, no dependency. What's left to make it usable:

- A button in the Pocket UI (pocket-ux lane) that renders the current card at `status().widthPx × heightPx` and calls `show`. The engine already draws cards at any size.
- Test on a real adapter: USB-C → HDMI (iPhone 15 and later) or Lightning Digital AV Adapter. The simulator has *I/O → External Displays* to emulate a screen; that's the first check. Lightning adapters are known to cap at 1080p and may scale; `currentMode` shows what the adapter reports.
- AirPlay to an Apple TV adds latency and compression: fine to check framing, not for colour or pixel checks. Say so in the UI.
- Moving content (60 fps patterns) would need a `CADisplayLink`-driven view or a second WKWebView on the external window, not a PNG. Out of the spike.

## Known risks (to confirm on the simulator, then a device)

- **WebCodecs H.264.** Safari has `VideoEncoder` since 16.4 and WKWebView exposes it on iOS 17+. The export asks for `avc1.640033` (High 5.1) with `avc: { format: 'avc' }` and `latencyMode: 'realtime'`, and checks `isConfigSupported` first, so an unsupported setup fails with a clear message, not a broken file. The simulator encodes with the Mac's VideoToolbox, so a simulator pass doesn't prove the iPhone SE; a device test is needed.
- **Memory.** WKWebView's content process is killed well below desktop limits on a 4 GB iPhone SE. Large cards (several 4K outputs) and long MP4s are the risk. The MP4 export keeps only compressed chunks, which helps.
- **Layout.** The current UI is built for a desktop window; on 375 pt it will be cramped. That's pocket-ux's job.
- **Fonts and pdf.js** load locally (no network), so offline should work.

## Dependencies added (owner's OK needed before merging)

| Package | Version | Kind | Why | Web bundle cost |
| --- | --- | --- | --- | --- |
| `@capacitor/core` | 8.6.3 | dependency | Capacitor runtime; required by the CLI and the iOS platform | 0: not imported by the web app |
| `@capacitor/ios` | 8.6.3 | dependency | The native iOS shell (Swift package) | 0: native only |
| `@capacitor/cli` | 8.6.3 | devDependency | `cap add / sync / open` | 0: build tool |

All three are MIT, by Ionic. Pinned exactly. No CocoaPods: Capacitor 8 uses Swift Package Manager. The native app size is not measured yet (needs an Xcode build).

## Signing and the Apple Developer account

- **Simulator:** no account, no signing.
- **The owner's own iPhone:** a free Apple ID in Xcode can sign a development build, valid 7 days, a few devices.
- **TestFlight and App Store:** Apple Developer Program, 99 USD a year, in the owner's name or the company's (D-U-N-S number for a company). Then: a bundle id registered on that account, the final app id in `capacitor.config.json` and the Xcode project, an App Store privacy label (the app collects nothing; Photos is add-only), and app icons and splash (the Capacitor defaults are in place now).
- Only the owner can create the account or sign in. Agents don't.

## Rules kept

- No change to `next.config.ts`, Electron main or preload, or `desktop/` files.
- No change to `src/`: the iOS shell adapts to the web app, not the other way round.
