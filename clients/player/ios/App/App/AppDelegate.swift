import UIKit
import Capacitor
import Foundation

@objc(LanDiscoveryPlugin)
public class LanDiscoveryPlugin: CAPPlugin, CAPBridgedPlugin, NetServiceBrowserDelegate, NetServiceDelegate {
    public let identifier = "LanDiscoveryPlugin"
    public let jsName = "LanDiscovery"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "discover", returnType: CAPPluginReturnPromise)
    ]

    private var browser: NetServiceBrowser?
    private var pendingCall: CAPPluginCall?
    private var services: [String: JSObject] = [:]

    @objc public func discover(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.pendingCall == nil else {
                call.reject("A LAN discovery scan is already running.")
                return
            }
            self.pendingCall = call
            self.services.removeAll()
            let browser = NetServiceBrowser()
            self.browser = browser
            browser.delegate = self
            browser.searchForServices(ofType: "_digital-kiosk._tcp.", inDomain: "local.")
            DispatchQueue.main.asyncAfter(deadline: .now() + 3.5) {
                self.finishScan()
            }
        }
    }

    public func netServiceBrowser(_ browser: NetServiceBrowser, didFind service: NetService, moreComing: Bool) {
        service.delegate = self
        service.resolve(withTimeout: 2)
    }

    public func netServiceDidResolveAddress(_ sender: NetService) {
        guard
            let txtRecord = sender.txtRecordData(),
            let hostValue = sender.hostName,
            sender.port > 0
        else { return }
        let txt = NetService.dictionary(fromTXTRecord: txtRecord)
        func value(_ key: String) -> String? {
            guard let data = txt[key], let text = String(data: data, encoding: .utf8) else { return nil }
            return text
        }
        guard
            let instanceId = value("id"),
            let secureOrigin = value("secureOrigin"),
            instanceId.range(of: "^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$", options: [.regularExpression, .caseInsensitive]) != nil,
            value("protocol") == "digital-kiosk-central-v1",
            value("scheme") == "http"
        else { return }
        let scheme = "http"
        var host = hostValue.trimmingCharacters(in: CharacterSet(charactersIn: "."))
        if host.contains(":") && !host.hasPrefix("[") {
            host = "[\(host)]"
        }
        let result: JSObject = [
            "instanceId": instanceId,
            "url": "\(scheme)://\(host):\(sender.port)",
            "secureOrigin": secureOrigin
        ]
        services[instanceId] = result
    }

    public func netServiceBrowser(_ browser: NetServiceBrowser, didNotSearch errorDict: [String: NSNumber]) {
        finishScan()
    }

    private func finishScan() {
        guard let call = pendingCall else { return }
        browser?.stop()
        browser = nil
        pendingCall = nil
        call.resolve(["services": Array(services.values)])
    }
}

class PlayerBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(LanDiscoveryPlugin())
    }
}

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Override point for customization after application launch.
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ application: UIApplication,
                     configurationForConnecting connectingSceneSession: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration",
                                          sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}
