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
    /// A plain layer, not a UIImageView: `contentsScale` = the screen's scale and `contentsGravity` = top-left draw
    /// the image without any resampling, whatever the screen's point scale is.
    private let cardLayer = CALayer()
    private var image: CGImage?
    private var modeObserver: NSObjectProtocol?
    var onChange: ((_ status: [String: Any]) -> Void)?

    func attach(_ scene: UIWindowScene) {
        let screen = scene.screen
        // iOS shrinks external content by default to stay clear of a TV's overscan, which resamples every pixel.
        // A test card must land 1:1, so overscan compensation is off.
        screen.overscanCompensation = .none
        let window = UIWindow(windowScene: scene)
        window.frame = scene.coordinateSpace.bounds
        let root = ExternalDisplayViewController()
        root.view.backgroundColor = .black
        cardLayer.magnificationFilter = .nearest
        cardLayer.minificationFilter = .nearest
        cardLayer.contentsGravity = .topLeft
        cardLayer.masksToBounds = true
        cardLayer.actions = ["contents": NSNull(), "bounds": NSNull(), "position": NSNull()]
        root.view.layer.addSublayer(cardLayer)
        window.rootViewController = root
        window.isHidden = false
        self.window = window
        modeObserver = NotificationCenter.default.addObserver(forName: UIScreen.modeDidChangeNotification, object: screen, queue: .main) { [weak self] _ in
            self?.sceneGeometryChanged()
        }
        layout()
        onChange?(status())
    }

    func detach() {
        if let observer = modeObserver { NotificationCenter.default.removeObserver(observer) }
        modeObserver = nil
        cardLayer.removeFromSuperlayer()
        window?.isHidden = true
        window = nil
        onChange?(status())
    }

    /// `widthPx` × `heightPx` is the external scene's size in physical pixels: the size a card needs to fill it 1:1.
    /// It comes from the scene's bounds × scale, which is what is actually drawn. `UIScreen.currentMode` can stay on
    /// an earlier mode after the display renegotiates (seen on the iOS 27.2 simulator: 720×480 reported while the
    /// scene was 1920×1080), so it is only reported as `modeWidthPx` × `modeHeightPx` for diagnosis.
    func status() -> [String: Any] {
        guard let window = window, let scene = window.windowScene else { return ["connected": false] }
        let screen = scene.screen
        let scale = screen.scale
        let bounds = scene.coordinateSpace.bounds
        let width = Int((bounds.width * scale).rounded())
        let height = Int((bounds.height * scale).rounded())
        let mode = screen.currentMode?.size ?? .zero
        var result: [String: Any] = [
            "connected": true,
            "widthPx": width,
            "heightPx": height,
            "scale": scale,
            "maxFps": screen.maximumFramesPerSecond,
            "modeWidthPx": Int(mode.width),
            "modeHeightPx": Int(mode.height),
        ]
        if let image = image {
            result["imageWidthPx"] = image.width
            result["imageHeightPx"] = image.height
            result["fillsScreen"] = image.width == width && image.height == height
        }
        return result
    }

    /// The display switched modes without reconnecting: resize the window, redraw, tell the page.
    func sceneGeometryChanged() {
        guard let window = window, let scene = window.windowScene else { return }
        window.frame = scene.coordinateSpace.bounds
        layout()
        onChange?(status())
    }

    func show(_ image: CGImage?) {
        self.image = image
        layout()
    }

    private func layout() {
        guard let window = window, let screen = window.windowScene?.screen else { return }
        // One image pixel per screen pixel: the layer is sized in points = pixels / scale, its contents are drawn at
        // the same scale, and it sits at the origin, so no edge falls between two screen pixels. A card smaller than
        // the screen leaves black on the right and bottom; a larger one is cropped, never scaled.
        let scale = screen.scale
        cardLayer.contentsScale = scale
        cardLayer.contents = image
        if let image = image {
            let size = CGSize(width: CGFloat(image.width) / scale, height: CGFloat(image.height) / scale)
            let bounds = window.bounds.size
            cardLayer.frame = CGRect(x: 0, y: 0, width: min(size.width, bounds.width), height: min(size.height, bounds.height))
        } else {
            cardLayer.frame = .zero
        }
    }
}

/// The external screen shows nothing but the card: no status bar, no home indicator.
private final class ExternalDisplayViewController: UIViewController {
    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
}

class ExternalDisplaySceneDelegate: UIResponder, UIWindowSceneDelegate {
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        ExternalDisplay.shared.attach(windowScene)
    }

    func windowScene(_ windowScene: UIWindowScene, didUpdate previousCoordinateSpace: UICoordinateSpace,
                     interfaceOrientation previousInterfaceOrientation: UIInterfaceOrientation,
                     traitCollection previousTraitCollection: UITraitCollection) {
        ExternalDisplay.shared.sceneGeometryChanged()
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
              let image = UIImage(data: data, scale: 1)?.cgImage else {
            call.reject("No PNG data.")
            return
        }
        DispatchQueue.main.async {
            guard ExternalDisplay.shared.window != nil else {
                call.reject("No external display connected.", "NO_DISPLAY")
                return
            }
            ExternalDisplay.shared.show(image)
            call.resolve(ExternalDisplay.shared.status())
        }
    }

    @objc func clear(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            ExternalDisplay.shared.show(nil)
            call.resolve()
        }
    }
}
