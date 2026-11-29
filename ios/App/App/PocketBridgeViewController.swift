import UIKit
import WebKit
import Capacitor

/// Pixel Pocket's Capacitor root view controller (docs/integrations/IOS.md).
///
/// It adds two app-local plugins and one user script, and leaves the web app untouched:
/// - `PocketShare`: the web app saves files with `<a download>` on a blob: URL, which WKWebView ignores. The user
///   script below turns those clicks into a call to this plugin, which opens the iOS share sheet
///   (Save Image / Save Video to Photos, Files, AirDrop).
/// - `ExternalDisplay`: shows a PNG at one image pixel per screen pixel on an HDMI or AirPlay second screen.
class PocketBridgeViewController: CAPBridgeViewController {
    /// iOS 27's `UISceneAccessoryRegistration`, kept alive for the app's lifetime (typed loosely: iOS 15 deployment).
    private var externalDisplayAccessory: AnyObject?

    override func viewDidLoad() {
        super.viewDidLoad()
        // Since iOS 27 the system gives an app the external display's non-interactive scene only when a view
        // controller registers it as a scene accessory; the Info.plist scene configuration alone is no longer enough
        // (seen on the iOS 27.2 simulator: SpringBoard registered Pocket as a host but never connected the scene).
        // iOS 15 to 26 keep using the Info.plist route and AppDelegate.
        if #available(iOS 27.0, *) {
            let configuration = UISceneConfiguration(name: "External Display", sessionRole: .windowExternalDisplayNonInteractive)
            configuration.delegateClass = ExternalDisplaySceneDelegate.self
            let registration = registerSceneAccessory(.externalNonInteractive(sceneConfiguration: configuration))
            registration.isEnabled = true
            externalDisplayAccessory = registration
        }
    }

    override func router() -> Router {
        return StaticExportRouter()
    }

    override func capacitorDidLoad() {
        // Added here, not in webViewConfiguration(for:): Capacitor swaps in its own userContentController after that
        // call, which drops scripts added there. capacitorDidLoad runs before the first page load.
        let script = WKUserScript(source: PocketBridgeViewController.downloadShim,
                                  injectionTime: .atDocumentStart,
                                  forMainFrameOnly: true)
        webView?.configuration.userContentController.addUserScript(script)
        bridge?.registerPluginInstance(PocketSharePlugin())
        bridge?.registerPluginInstance(ExternalDisplayPlugin())
    }

    /// Runs before the app's own scripts. Only anchors with a `download` attribute and a blob: or data: href are
    /// rerouted; every other click behaves as in Safari.
    static let downloadShim = """
    (function () {
      var original = HTMLAnchorElement.prototype.click;
      function plugin() {
        var cap = window.Capacitor;
        return cap && cap.Plugins && cap.Plugins.PocketShare;
      }
      function wanted(a) {
        return a && a.hasAttribute('download') && /^(blob|data):/.test(a.href || '') && plugin();
      }
      function share(a) {
        var name = a.getAttribute('download') || 'pixel-pocket';
        fetch(a.href).then(function (r) { return r.blob(); }).then(function (blob) {
          return new Promise(function (resolve, reject) {
            var reader = new FileReader();
            reader.onload = function () { resolve(String(reader.result).split(',')[1] || ''); };
            reader.onerror = function () { reject(reader.error); };
            reader.readAsDataURL(blob);
          }).then(function (data) {
            return plugin().share({ name: name, mime: blob.type || 'application/octet-stream', data: data });
          });
        }).catch(function (e) { console.error('Pixel Pocket share failed: ' + (e && e.message ? e.message : e)); });
      }
      HTMLAnchorElement.prototype.click = function () {
        if (wanted(this)) { share(this); return; }
        return original.apply(this, arguments);
      };
      document.addEventListener('click', function (event) {
        var a = event.target && event.target.closest ? event.target.closest('a') : null;
        if (wanted(a)) { event.preventDefault(); share(a); }
      }, true);
    })();
    """
}

/// Capacitor's default router serves index.html for every path without an extension (a single-page app).
/// Next's static export writes one file per page instead (`/pocket` → `pocket.html`), so a clean path like
/// `/pocket` opened the home page. This router serves `<path>.html` when that file exists, then falls back to
/// index.html as before. Paths with an extension are served as they are.
struct StaticExportRouter: Router {
    var basePath: String = ""

    func route(for path: String) -> String {
        let pathUrl = URL(fileURLWithPath: path)
        guard pathUrl.pathExtension.isEmpty else { return basePath + path }
        let trimmed = path.hasSuffix("/") ? String(path.dropLast()) : path
        if !trimmed.isEmpty {
            let page = basePath + trimmed + ".html"
            if FileManager.default.fileExists(atPath: page) { return page }
        }
        return basePath + "/index.html"
    }
}
