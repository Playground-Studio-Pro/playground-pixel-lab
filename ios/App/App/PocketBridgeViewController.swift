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
    override func webViewConfiguration(for instanceConfiguration: InstanceConfiguration) -> WKWebViewConfiguration {
        let configuration = super.webViewConfiguration(for: instanceConfiguration)
        let script = WKUserScript(source: PocketBridgeViewController.downloadShim,
                                  injectionTime: .atDocumentStart,
                                  forMainFrameOnly: true)
        configuration.userContentController.addUserScript(script)
        return configuration
    }

    override func capacitorDidLoad() {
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
