# iOS (Pixel Pocket on iPhone)

Status: **ready for a cable test on the owner's iPhone; TestFlight needs an Apple Developer account** (checklist below). The Capacitor shell is on `main` (PRs #80 and #85); device prep and the external display in `feature/pocket-ios-device`. Proposal from the Pixel Pocket plan (kept outside the repo): the same web app, packaged for iOS with Capacitor.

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
| App opens on Pocket | **Works.** Opens `/pocket` even when a project was last open in the desktop workspace (`server.appStartPath`) |
| Test card on an external display | **Works at 1920 × 1080** (simulated screen, see *External display*): OUT 1 card 1920 × 1080 lands 1:1, cabinet edges on exact 192 px steps, no resampling. Needs the web-side button (requested from the Lead). A 2× screen (4K) can't be tested on the simulator; real adapter still to test |
| App icon, name, launch screen | Icon and *Pixel Pocket* name **seen** on the home screen. Launch screen compiled, not seen: iOS kept the previous install's cached launch snapshot (check on the device) |

The simulator encodes with the Mac's VideoToolbox, so an iPhone SE device test is still needed for MP4 speed and memory.

### Fixes found on the simulator

1. **`/pocket` opened the home page.** Capacitor's default router serves `index.html` for any path without an extension (a single-page app). Next's static export writes `pocket.html`. `StaticExportRouter` in `PocketBridgeViewController.swift` serves `<path>.html` when it exists.
2. **Save PNG did nothing**, and iOS logged a failed attempt to open the `blob:` URL. The download shim was added in `webViewConfiguration(for:)`, but Capacitor swaps in its own `userContentController` after that call, so the script was dropped. It is now added in `capacitorDidLoad()`.
3. **MP4 export stopped with "Encoder reordered or dropped a frame."** A probe in the simulator's Safari (300 frames, 30 and 60 fps, realtime and quality) gets every frame back in order, but some timestamps come back 1 µs low: `4033332` for `4033333`. WebKit passes them through its own time base. `exportMp4` compared them exactly. The file's timing comes from the frame count, not from that value, so `src/modules/output/video-export.ts` now accepts a drift under half a frame. A reordered or dropped frame is off by a whole frame or more and is still rejected. Covered by a new test in `tests/output-video.test.ts`.
4. **Build error:** `UISceneSession.Role.windowExternalDisplayNonInteractive` is iOS 16+, and the target is iOS 15. `AppDelegate` checks the version, and `Info.plist` declares the iOS 15 role too.
5. **The workspace opened on launch** when a project was last open there; it doesn't fit a phone. `capacitor.config.json` sets `server.appStartPath: "/pocket"`, read only by the iOS shell, so web and Electron start as before.
6. **The external display stayed empty on iOS 27.** SpringBoard registered Pocket as a host for the external screen but never connected the scene: since iOS 27 an app gets the external display only by registering a *scene accessory* (`UIViewController.registerSceneAccessory(.externalNonInteractive(…))`). `PocketBridgeViewController` registers it on iOS 27+; iOS 15–26 keep the `Info.plist` route.
7. **External display: wrong size reported, and a 2× blow-up waiting to happen.** `status()` used `UIScreen.currentMode`, which stayed at 720 × 480 after the screen switched to 1920 × 1080; it now uses the scene's bounds × scale. The card was a `UIImageView` showing a scale-1 image in a frame sized for the screen's scale, which would draw it 2× on a 4K (2×) screen; it is now a `CALayer` whose `contentsScale` is the screen's scale. Overscan compensation is off, so iOS doesn't shrink the picture for TV edges.

### Seen, not fixed here (other lanes)

- The Pixel Lab home page is wider than 375 pt: the whole page scrolls sideways to reach *Pixel Pocket* and *Import project file*.
- The Pocket wordmark links back to Pixel Lab (`/`), which on the phone reopens the desktop workspace. On iOS that link could be hidden (pocket-ux lane).

### Run it

```bash
npm ci
npm run build:ios
npm run open:ios
```
In Xcode, pick an *iPhone SE (3rd generation)* simulator and Run. Simulator builds don't need signing. To run on an iPhone, see *Run Pocket on your own iPhone* below. iOS 27.2 doesn't ship an SE simulator; create one with `xcrun simctl create "iPhone SE (3rd generation)" com.apple.CoreSimulator.SimDeviceType.iPhone-SE-3rd-generation com.apple.CoreSimulator.SimRuntime.iOS-27-2`.

Swift Package Manager fetches Capacitor's iOS framework from `github.com/ionic-team/capacitor-swift-pm` at 8.6.3, pinned in `Package.resolved`, so the first build needs network.

## How it is built

- `scripts/ios/build-web.mjs` reuses Desktop's staging (`desktop/scripts/stage.mjs`, unchanged). The staging copies the app into `desktop/.staging/app` with a wrapper `next.config.ts` that adds `output: 'export'`, `cacheComponents: false`, `partialPrefetching: false` and `images.unoptimized` only when `PIXEL_LAB_STATIC=1`. So **the repo's `next.config.ts` is not changed**, and `npm run build` and the Electron build behave as before. The export is copied to `ios-web/` (gitignored).
- `npm run build:ios` = that export + `cap sync ios`, which copies `ios-web/` into `ios/App/App/public` (gitignored) and regenerates `ios/App/CapApp-SPM/Package.swift`.
- `capacitor.config.json`: app id `com.playgroundstudio.pixelpocket` (the owner confirms or changes it before registering it on the developer account), name *Pixel Pocket*, opens on `/pocket`, black background, no content inset.
- Capacitor serves the files from `capacitor://localhost/`, a secure context, so WebCodecs, `crypto.subtle` and IndexedDB are available as in Safari. Absolute `/_next/...` paths resolve against that origin.
- The web app has no Capacitor import. Native features are reached through `window.Capacitor.Plugins`, injected by the native shell, so the web bundle is unchanged.

### Native files (`ios/App/App/`)

| File | What it does |
| --- | --- |
| `PocketBridgeViewController.swift` | Subclass of `CAPBridgeViewController`. Registers the two plugins below, serves `<page>.html` for clean paths (`StaticExportRouter`), and adds a user script that runs before the app. The app saves files with `<a download>` on a `blob:` URL, which WKWebView ignores; the script reroutes only those clicks to `PocketShare`. Other links behave as before. |
| `PocketSharePlugin.swift` | Writes the file to the app's temporary folder under its own name and opens the iOS share sheet: *Save Image* / *Save Video* (Photos), *Save to Files*, AirDrop. |
| `ExternalDisplay.swift` | External screen support, below. |
| `SceneDelegate.swift`, `AppDelegate.swift`, `Info.plist` | Use the subclass; route the external display scene (iOS 15–26); `NSPhotoLibraryAddUsageDescription` for Save to Photos; `ITSAppUsesNonExemptEncryption` = NO; requires `arm64`. |
| `PrivacyInfo.xcprivacy` | The app's privacy manifest: no tracking, no data collected, no required-reason API in the app's own code. Capacitor ships its own inside its framework. |
| `Assets.xcassets/AppIcon`, `LaunchMark`, `Base.lproj/LaunchScreen.storyboard` | Icon and launch screen in the Pocket style: black, the 2×2 wordmark tile, a faint LED glow on the icon. Made by `scripts/ios/brand-assets.py` (run by hand, needs Pillow). The old `Splash` image set is no longer used. |

The file travels from the page to native code as base64 over the Capacitor bridge, which costs about 2.3× its size in memory for a moment. That's fine for PNGs and short clips. Long MP4s should move to a file written by native code (`@capacitor/filesystem`) instead; not needed for the spike.

## External display (HDMI / AirPlay)

Without any code, iOS **mirrors** the phone: the test card appears letterboxed and scaled, with the iPhone's UI around it. That is useless for a wall.

To show something else, the app has to put its own window on the external screen, which connects as its own scene with the role `UIWindowSceneSessionRoleExternalDisplayNonInteractive`. The app:

- on iOS 27+, registers that scene as a scene accessory from `PocketBridgeViewController` (required since iOS 27); on iOS 15–26, declares the role in `Info.plist` and returns `ExternalDisplaySceneDelegate` for it in `AppDelegate`;
- turns off overscan compensation and puts a black window on that screen with one `CALayer`: its contents are drawn at the screen's scale, top-left, nearest-neighbour, so **one image pixel lands on one screen pixel**. A card smaller than the screen leaves black right and below; a larger one is cropped from the top-left, never scaled. The card stays up if the screen reconnects;
- exposes a plugin, `Capacitor.Plugins.ExternalDisplay`:
  - `status()` → `{ connected, widthPx, heightPx, scale, maxFps, modeWidthPx, modeHeightPx }`. `widthPx × heightPx` is the scene's size in pixels, the size a card needs to fill the screen; the `mode…` values are what `UIScreen.currentMode` claims, for diagnosis only;
  - `show({ data })` with a base64 PNG → the same, plus `imageWidthPx`, `imageHeightPx` and `fillsScreen`;
  - `clear()`;
  - a `change` event when a screen connects, disconnects or changes mode.

About 200 lines of Swift, no dependency. What's left to make it usable:

- **The button (web side, requested from the Lead):** *Show on external display* in `src/components/pocket/result.tsx` is still a placeholder. The proposed change calls `status()`, renders the selected card with the existing `cardPng`, sends it with `show`, and says either *one pixel per screen pixel* or *the display runs at W×H, this card is w×h, shown 1:1 from the top-left, not scaled*. It was tested in a scratch build, not committed here. To fill a screen whose mode differs from the output, the card should be the output's raster and the adapter set to that mode, not a rescaled card.
- Test on a real adapter: USB-C → HDMI (iPhone 15 and later) or Lightning Digital AV Adapter (an iPhone SE has Lightning). Lightning adapters are known to cap at 1080p and may scale on their side; the plugin can't see that, so check the edges of the card on the screen.

### Testing it on the simulator

Xcode 27.2 here has no separate Simulator app, so there is no *I/O → External Displays* menu. `simctl` does the same:

```bash
xcrun simctl io booted enumerate                                   # find the TVOut screen's id (2 here)
xcrun simctl io booted screenConfig --display=2 power on
xcrun simctl io booted screenConfig --display=2 geometry 1920x1080@1
xcrun simctl io booted screenshot --display=2 external.png          # what the external screen shows
xcrun simctl io booted screenConfig --display=2 power off           # when done
```

The phone's status bar shows the AirPlay icon while Pocket owns the screen. 1920 × 1080 works. 3840 × 2160 at 2× disconnects the simulated screen and it doesn't come back, so the 2× path is untested.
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

## Run Pocket on your own iPhone (cable, free Apple ID)

For the owner. No paid account needed. Only you sign in and pick the team; agents never do. A free signature lasts **7 days**, then the app stops opening until you Run it again from Xcode (your projects stay on the phone).

**Once, on the Mac**

1. In the repo: `npm ci`, then `npm run build:ios`.
2. `npm run open:ios` opens the project in Xcode.
3. Xcode → **Settings… → Accounts → +** → *Apple Account* → sign in with your Apple ID. Xcode creates a *Personal Team* for it.

**Once, in the project**

4. In the left column click **App** (blue icon), then the **App** target → **Signing & Capabilities**.
5. Tick **Automatically manage signing**. **Team**: your name *(Personal Team)*.
6. **Bundle Identifier**: `com.playgroundstudio.pixelpocket`. If Xcode says it isn't available, it's taken by another account: add a suffix of yours, for example `com.playgroundstudio.pixelpocket.dev`, and don't commit that change (it's only for your phone). Xcode shows *Signing Certificate: Apple Development* when it's done.

**Once, on the iPhone**

7. Connect it by cable, unlock it, and tap **Trust** on *Trust This Computer?*.
8. **Settings → Privacy & Security → Developer Mode** → on. The phone restarts; confirm *Turn On* after it starts again. (The switch appears only after the phone has been connected to Xcode once.)

**Each time**

9. In Xcode's toolbar, pick your iPhone as the run destination (top centre), then **Run** (▶).
10. The first time, the phone refuses to open an app from an untrusted developer. On the phone: **Settings → General → VPN & Device Management** → under *Developer App*, tap your Apple ID → **Trust "Apple Development: …"** → **Trust**. Run again from Xcode.

**What to test on the phone**

- It opens on Pocket. New project → the guided flow → *Save PNG* (Photos asks once for add-only access) and *Export MP4*. Note how long the MP4 takes and whether the app reloads (memory) on a long video.
- With a Lightning Digital AV Adapter and an HDMI screen (once the button is merged): *Show on external display*, and check the card's edges and cabinet grid on the screen.
- The launch screen: black with the small Pocket tile.

If Xcode says *Failed to register bundle identifier* or *maximum number of apps*: a free team can sign a few apps per week; use the suffixed id from step 6 or wait. *iOS version not supported*: update Xcode or the phone so Xcode has support for the phone's iOS.

## TestFlight readiness checklist

What's ready in the repo is ticked. The rest needs the owner (account and App Store Connect) or a later PR.

**Apple Developer Program** (owner)

- [ ] Enrol at developer.apple.com/programs: 99 USD a year. As an individual (your name shows as the seller) or as an organisation (company name; needs a D-U-N-S number, free, takes days to weeks).
- [ ] In Xcode → Settings → Accounts, the team switches from *Personal Team* to the paid team; pick it in Signing & Capabilities.

**App identity**

- [x] Display name *Pixel Pocket*, version 1.0 (build 1), iPhone and iPad, iOS 15 and later, `arm64`.
- [ ] Owner confirms the bundle id `com.playgroundstudio.pixelpocket` (can't change after the first upload) and registers it: developer.apple.com → Certificates, Identifiers & Profiles → Identifiers → +, or let Xcode do it with automatic signing.
- [x] App icon 1024 × 1024, opaque, Pocket style (`scripts/ios/brand-assets.py`).
- [x] Launch screen in the Pocket style.
- [ ] Each upload needs a higher build number (Xcode → target → General → Build).

**App Store Connect record** (owner, appstoreconnect.apple.com → Apps → +)

- [ ] New app: platform iOS, name (must be unique on the App Store: *Pixel Pocket* may be taken; have a second choice such as *Pixel Pocket LED*), primary language, the bundle id above, an SKU (any internal id).
- [ ] For TestFlight only: *Test Information* (feedback email, what to test), and for external testers a short beta description and Apple's beta review (usually a day). Internal testers (up to 100 people on the team) need no review.
- [ ] Later, for the App Store: category (Utilities or Productivity), age rating questionnaire, privacy policy URL (required even when nothing is collected), support URL, description, keywords, screenshots.

**Privacy**

- [x] `PrivacyInfo.xcprivacy` in the app: no tracking, no collected data, no required-reason API in the app's code. Capacitor's own manifest is inside its framework.
- [ ] App Privacy questionnaire in App Store Connect: **Data Not Collected**. True today: no accounts, no analytics, no crash reporting, projects stay on the device, files leave only through the share sheet when the user chooses. Revisit if any of that changes.
- [x] Permission text: Photos add-only (*Pixel Pocket saves the test cards and videos you export to Photos.*). No camera, microphone, location or network permission is used.

**Export compliance**

- [x] `ITSAppUsesNonExemptEncryption` = NO in `Info.plist`: the app has no encryption of its own (it uses only Apple's system HTTPS/WebKit), so App Store Connect won't ask the question on every upload.

**Screenshots** (needed for external TestFlight's App Store page and for the App Store, not for internal testing)

- [ ] iPhone 6.9" (1320 × 2868 or 1290 × 2796) is required; Apple scales it down for smaller iPhones. iPad 13" (2064 × 2752) only if iPad stays in the device family; otherwise set the target to iPhone only before the first upload.
- [ ] 3 to 10 per size: home, the guided flow, the test card result, the external display. A simulator of that size works: `xcrun simctl io booted screenshot shot.png`.

**Build and upload** (owner, with the paid team selected)

- [ ] `npm ci && npm run build:ios`, then in Xcode: destination *Any iOS Device (arm64)* → **Product → Archive** → Organizer → **Distribute App → TestFlight & App Store** → Upload.
- [ ] The build appears in App Store Connect → TestFlight after processing (minutes to an hour); add testers.

**Before external testers**

- [ ] Device test from the cable section passed (MP4 speed and memory on an iPhone SE, external display on a real adapter).
- [ ] The *Show on external display* button merged (web side).
- [ ] Capacitor dependencies approved by the owner (table above).

## Rules kept

- No change to `next.config.ts`, Electron main or preload, or `desktop/` files.
- No change to `src/`: the iOS shell adapts to the web app, not the other way round.
