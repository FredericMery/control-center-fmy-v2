import SwiftUI
import WebKit
import UIKit

@main
struct HPlusPreviewApp: App {
    var body: some Scene {
        WindowGroup {
            HPlusWebView()
                .background(Color(red: 0.03, green: 0.045, blue: 0.07))
                .preferredColorScheme(.dark)
        }
    }
}

struct HPlusWebView: UIViewRepresentable {
    // Exact Preview host only. Production is deliberately not included in this test build.
    static let baseURL = URL(string: "https://control-center-fmy-v2-git-agenda-1943c3-frederic-merys-projects.vercel.app")!
    func makeCoordinator() -> Coordinator { Coordinator() }
    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        config.userContentController.addScriptMessageHandler(context.coordinator.bridge, contentWorld: .page, name: "hplusCalendar")
        let view = WKWebView(frame: .zero, configuration: config)
        context.coordinator.bridge.webView = view
        context.coordinator.bridge.startObserving()
        view.navigationDelegate = context.coordinator
        view.allowsBackForwardNavigationGestures = true
        view.isOpaque = false
        view.backgroundColor = UIColor(red: 0.03, green: 0.045, blue: 0.07, alpha: 1)
        view.scrollView.backgroundColor = view.backgroundColor
        view.load(URLRequest(url: Self.baseURL))
        return view
    }
    func updateUIView(_ uiView: WKWebView, context: Context) {}
    static func dismantleUIView(_ uiView: WKWebView, coordinator: Coordinator) {
        uiView.configuration.userContentController.removeScriptMessageHandler(forName: "hplusCalendar", contentWorld: .page)
        uiView.navigationDelegate = nil
        coordinator.bridge.stopObserving()
    }
    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate {
        let bridge = CalendarBridge(trustedHost: HPlusWebView.baseURL.host!)
        func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = navigationAction.request.url else { decisionHandler(.cancel); return }
            if url.scheme == "https", url.host == HPlusWebView.baseURL.host, url.port == nil || url.port == 443 {
                decisionHandler(.allow)
            } else {
                decisionHandler(.cancel)
                // Never expose the local calendar bridge to third-party pages.
                if (navigationAction.navigationType == .linkActivated || navigationAction.targetFrame == nil),
                   ["https", "http", "mailto", "tel"].contains(url.scheme ?? "") {
                    UIApplication.shared.open(url)
                }
            }
        }
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }
    }
}
