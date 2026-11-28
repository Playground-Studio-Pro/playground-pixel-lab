import UIKit
import Capacitor

/// HDMI (USB-C / Lightning adapter) or AirPlay second screen.
///
/// iOS mirrors the phone until the app puts its own window on the external screen's scene. Info.plist declares a
/// scene configuration for the role `UIWindowSceneSessionRoleExternalDisplayNonInteractive`, and iOS then connects
/// `ExternalDisplaySceneDelegate` whenever a screen is plugged in. The window shows a black background and one image,
/// drawn at one image pixel per physical screen pixel with nearest-neighbour filtering. A test card larger than the
/// screen is cropped from the top-left corner, never scaled: a scaled card would lie about the wall.
final class ExternalDisplay {
    static let shared = ExternalDisplay()
    private(set) var window: UIWindow?
    private let imageView = UIImageView()
    var onChange: ((_ status: [String: Any]) -> Void)?

    func attach(_ scene: UIWindowScene) {
        let window = UIWindow(windowScene: scene)
        let root = UIViewController()
        root.view.backgroundColor = .black
        imageView.layer.magnificationFilter = .nearest
        imageView.layer.minificationFilter = .nearest
        imageView.contentMode = .topLeft
        imageView.clipsToBounds = true
        root.view.addSubview(imageView)
        window.rootViewController = root
        window.isHidden = false
        self.window = window
        layout()
        onChange?(status())
    }

    func detach() {
        window?.isHidden = true
        window = nil
        onChange?(status())
    }

    func status() -> [String: Any] {
        guard let screen = window?.windowScene?.screen else { return ["connected": false] }
        let mode = screen.currentMode?.size ?? .zero
        return [
            "connected": true,
            "widthPx": Int(mode.width),
            "heightPx": Int(mode.height),
            "scale": screen.scale,
            "maxFps": screen.maximumFramesPerSecond,
        ]
    }

    func show(_ image: UIImage?) {
        imageView.image = image
        layout()
    }

    private func layout() {
        guard let window = window, let root = window.rootViewController else { return }
        // Points = pixels / scale, so one image pixel lands on one screen pixel.
        let scale = window.windowScene?.screen.scale ?? 1
        if let image = imageView.image, let cg = image.cgImage {
            imageView.frame = CGRect(x: 0, y: 0, width: CGFloat(cg.width) / scale, height: CGFloat(cg.height) / scale)
        } else {
            imageView.frame = .zero
        }
        root.view.setNeedsLayout()
    }
}

class ExternalDisplaySceneDelegate: UIResponder, UIWindowSceneDelegate {
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        ExternalDisplay.shared.attach(windowScene)
    }

    func sceneDidDisconnect(_ scene: UIScene) {
        ExternalDisplay.shared.detach()
    }
}

/// JS: `Capacitor.Plugins.ExternalDisplay.status()`, `.show({ data: <base64 PNG> })`, `.clear()`,
/// and the `change` event with the same shape as `status()`.
@objc(ExternalDisplayPlugin)
public class ExternalDisplayPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ExternalDisplayPlugin"
    public let jsName = "ExternalDisplay"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "show", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
    ]

    override public func load() {
        ExternalDisplay.shared.onChange = { [weak self] status in
            self?.notifyListeners("change", data: status)
        }
    }

    @objc func status(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(ExternalDisplay.shared.status()) }
    }

    @objc func show(_ call: CAPPluginCall) {
        guard let base64 = call.getString("data"), let data = Data(base64Encoded: base64),
              let image = UIImage(data: data, scale: 1) else {
            call.reject("No PNG data.")
            return
        }
        DispatchQueue.main.async {
            guard ExternalDisplay.shared.window != nil else {
                call.reject("No external display connected.", "NO_DISPLAY")
                return
            }
            ExternalDisplay.shared.show(image)
            var result = ExternalDisplay.shared.status()
            result["imageWidthPx"] = image.cgImage?.width ?? 0
            result["imageHeightPx"] = image.cgImage?.height ?? 0
            call.resolve(result)
        }
    }

    @objc func clear(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            ExternalDisplay.shared.show(nil)
            call.resolve()
        }
    }
}
