import UIKit
import Capacitor

/// Opens the iOS share sheet for one file the web app produced (PNG, MP4, ZIP, JSON...).
/// The file is written to the app's temporary folder under its own name, so AirDrop and Files keep that name.
@objc(PocketSharePlugin)
public class PocketSharePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PocketSharePlugin"
    public let jsName = "PocketShare"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "share", returnType: CAPPluginReturnPromise)
    ]

    @objc func share(_ call: CAPPluginCall) {
        guard let base64 = call.getString("data"), let data = Data(base64Encoded: base64) else {
            call.reject("No file data.")
            return
        }
        // Keep only the last path component: the name comes from the page.
        let name = (call.getString("name") ?? "pixel-pocket").components(separatedBy: "/").last ?? "pixel-pocket"
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("share", isDirectory: true)
        let url = folder.appendingPathComponent(name.isEmpty ? "pixel-pocket" : name)
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try? FileManager.default.removeItem(at: url)
            try data.write(to: url, options: .atomic)
        } catch {
            call.reject("Couldn't write \(name).", nil, error)
            return
        }
        DispatchQueue.main.async {
            guard let presenter = self.bridge?.viewController else {
                call.reject("No view to present the share sheet from.")
                return
            }
            let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
            // iPad needs an anchor for the popover.
            sheet.popoverPresentationController?.sourceView = presenter.view
            sheet.popoverPresentationController?.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 0, height: 0)
            sheet.completionWithItemsHandler = { activity, completed, _, error in
                if let error = error {
                    call.reject(error.localizedDescription, nil, error)
                } else {
                    call.resolve(["completed": completed, "activity": activity?.rawValue ?? ""])
                }
            }
            presenter.present(sheet, animated: true)
        }
    }
}
