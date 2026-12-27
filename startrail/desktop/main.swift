import AppKit
import WebKit

final class Startrail: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, WKScriptMessageHandlerWithReply {
    private let files = FileManager.default
    private let state: URL
    private var window: NSWindow!
    private var web: WKWebView!
    private var server: Process?
    private var loginProcess: Process?
    private var instagram: InstagramWindow?
    private var lifetime: Pipe?
    private var home: URL?
    private var stopped = false
    private var downloads: [WKDownload: (temporary: URL, destination: URL)] = [:]

    override init() {
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        state = ProcessInfo.processInfo.environment["STARTRAIL_DESKTOP_HOME"].map {
            URL(fileURLWithPath: $0, isDirectory: true)
        } ?? support.appendingPathComponent("StartrailWorkbench", isDirectory: true)
        super.init()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        setupMenu()
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "openSkydive")
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "openInstagram")
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.underPageBackgroundColor = NSColor(srgbRed: 0.082, green: 0.082, blue: 0.078, alpha: 1)
        web.loadHTMLString("""
        <!doctype html><meta charset="utf-8"><body style="margin:32px;background:#151514;color:#f2eee7;font:15px system-ui">正在启动星迹…</body>
        """, baseURL: nil)

        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1240, height: 900),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable],
                          backing: .buffered, defer: false)
        window.title = "星迹研究台"
        window.minSize = NSSize(width: 390, height: 520)
        window.contentView = web
        window.setFrameAutosaveName("StartrailWorkspace")
        if !window.setFrameUsingName("StartrailWorkspace") { window.center() }
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        startServer()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationWillTerminate(_ notification: Notification) {
        stopped = true
        if let loginProcess, loginProcess.isRunning { loginProcess.terminate() }
        stopServer()
    }

    private func startServer() {
        do {
            try files.createDirectory(at: state, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
            let process = bundledNode(script: "desktop-server.mjs", arguments: [state.path])
            let input = Pipe()
            let output = Pipe()
            process.standardInput = input
            process.standardOutput = output
            let log = state.appendingPathComponent("desktop.log")
            if !files.fileExists(atPath: log.path) { _ = files.createFile(atPath: log.path, contents: nil) }
            let errors = try FileHandle(forWritingTo: log)
            try errors.truncate(atOffset: 0)
            process.standardError = errors
            process.terminationHandler = { [weak self] process in
                DispatchQueue.main.async {
                    guard let self, self.server === process, !self.stopped else { return }
                    self.showFailure("后台服务已退出（\(process.terminationStatus)）。")
                }
            }
            try process.run()
            server = process
            lifetime = input
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                let handle = output.fileHandleForReading
                var line = Data()
                while !line.contains(10), line.count < 32 {
                    let part = handle.availableData
                    if part.isEmpty { break }
                    line.append(part)
                }
                let port = String(decoding: line, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
                DispatchQueue.main.async {
                    guard let self, !self.stopped, self.server === process, self.home == nil,
                          let number = UInt16(port), number > 0 else { return }
                    self.home = URL(string: "http://127.0.0.1:\(number)/")
                    self.openHome()
                }
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 15) { [weak self] in
                guard let self, self.server === process, self.home == nil, !self.stopped else { return }
                self.showFailure("后台服务启动超时。")
            }
        } catch {
            showFailure(error.localizedDescription)
        }
    }

    private func stopServer() {
        let process = server
        server = nil
        try? lifetime?.fileHandleForWriting.close()
        lifetime = nil
        if let process, process.isRunning { process.terminate() }
    }

    private func showFailure(_ reason: String) {
        stopServer()
        home = nil
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = "星迹暂时无法打开工作台"
        alert.informativeText = reason + "\n可从「文件 → 打开数据文件夹」查看 desktop.log。"
        alert.addButton(withTitle: "退出")
        alert.addButton(withTitle: "重试")
        alert.beginSheetModal(for: window) { [weak self] response in
            if response == .alertSecondButtonReturn { self?.startServer() }
            else { NSApp.terminate(nil) }
        }
    }

    @objc private func openHome() {
        if let home { web.load(URLRequest(url: home)) }
    }
    @objc private func reload() { web.reload() }
    @objc private func goBack() { if web.canGoBack { web.goBack() } }
    @objc private func revealData() { NSWorkspace.shared.open(state) }
    @objc private func openInstagram() {
        if instagram == nil {
            // A dedicated persistent store, separate from the local workspace and other profiles.
            let file = state.appendingPathComponent("instagram-profile-id")
            let existing = (try? String(contentsOf: file, encoding: .utf8)).flatMap(UUID.init(uuidString:))
            let profile = existing ?? UUID()
            if existing == nil {
                do { try profile.uuidString.write(to: file, atomically: true, encoding: .utf8) }
                catch { showLoginError("无法保存本机 Instagram 浏览器配置。"); return }
            }
            instagram = InstagramWindow(profile: profile)
        }
        instagram?.show()
    }

    @objc private func loginXiaohongshu() { login("xiaohongshu", name: "小红书") }
    @objc private func loginDouyin() { login("douyin", name: "抖音") }

    private func bundledNode(script: String, arguments: [String]) -> Process {
        let resources = Bundle.main.resourceURL!.appendingPathComponent("Startrail")
        let process = Process()
        process.executableURL = Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/node")
        process.arguments = [
            "--disable-warning=ExperimentalWarning", resources.appendingPathComponent(script).path
        ] + arguments
        process.currentDirectoryURL = state
        var environment = ProcessInfo.processInfo.environment
        environment["STARTRAIL_DATA"] = state.appendingPathComponent("data").path
        environment["STARTRAIL_BROWSER_CHANNEL"] = "chrome"
        process.environment = environment
        return process
    }

    private func login(_ platform: String, name: String) {
        guard home != nil, loginProcess == nil else { return }
        let process = bundledNode(script: "scripts/login-browser.mjs", arguments: [platform])
        let input = Pipe()
        process.standardInput = input
        process.standardOutput = FileHandle.nullDevice

        let alert = NSAlert()
        alert.messageText = "登录\(name)"
        alert.informativeText = "请在打开的 Google Chrome 窗口手动登录。登录完成后回到星迹确认。"
        alert.addButton(withTitle: "已登录")
        alert.addButton(withTitle: "取消")
        let log = state.appendingPathComponent("browser-login.log")
        do {
            if !files.fileExists(atPath: log.path) { _ = files.createFile(atPath: log.path, contents: nil) }
            let errors = try FileHandle(forWritingTo: log)
            try errors.truncate(atOffset: 0)
            process.standardError = errors
            process.terminationHandler = { [weak self] process in
                DispatchQueue.main.async {
                    guard let self, self.loginProcess === process, !self.stopped else { return }
                    self.loginProcess = nil
                    if let sheet = self.window.attachedSheet, sheet === alert.window {
                        self.window.endSheet(sheet, returnCode: .abort)
                    }
                    if process.terminationStatus == 0 {
                        self.web.evaluateJavaScript("document.dispatchEvent(new Event('startrail:refresh-health'))")
                    } else {
                        self.showLoginError("请确认已安装 Google Chrome，然后重试。详情见数据文件夹中的 browser-login.log。")
                    }
                }
            }
            try process.run()
            loginProcess = process
            alert.beginSheetModal(for: window) { [weak self] response in
                guard let self, self.loginProcess === process else { return }
                if response == .alertFirstButtonReturn, process.isRunning {
                    try? input.fileHandleForWriting.write(contentsOf: Data([10]))
                } else {
                    self.loginProcess = nil
                    if process.isRunning { process.terminate() }
                }
            }
        } catch {
            showLoginError(error.localizedDescription)
        }
    }

    private func showLoginError(_ message: String) {
        let alert = NSAlert()
        alert.messageText = "登录窗口未能完成"
        alert.informativeText = message
        alert.beginSheetModal(for: window)
    }

    private func setupMenu() {
        let main = NSMenu()
        func addMenu(_ title: String, _ configure: (NSMenu) -> Void) {
            let item = NSMenuItem()
            let menu = NSMenu(title: title)
            item.submenu = menu
            main.addItem(item)
            configure(menu)
        }
        func command(_ menu: NSMenu, _ title: String, _ action: Selector, _ shortcut: String) {
            let item = menu.addItem(withTitle: title, action: action, keyEquivalent: shortcut)
            item.target = self
        }
        addMenu("星迹") { menu in
            menu.addItem(withTitle: "关于星迹", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
            menu.addItem(.separator())
            menu.addItem(withTitle: "退出星迹", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        }
        addMenu("文件") { menu in
            command(menu, "研究工作台", #selector(openHome), "1")
            command(menu, "打开数据文件夹", #selector(revealData), "")
            menu.addItem(withTitle: "关闭窗口", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        }
        addMenu("渠道") { menu in
            command(menu, "Instagram 账号与验证", #selector(openInstagram), "")
            command(menu, "登录小红书", #selector(loginXiaohongshu), "")
            command(menu, "登录抖音", #selector(loginDouyin), "")
        }
        addMenu("编辑") { menu in
            menu.addItem(withTitle: "撤销", action: Selector(("undo:")), keyEquivalent: "z")
            menu.addItem(withTitle: "剪切", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
            menu.addItem(withTitle: "复制", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
            menu.addItem(withTitle: "粘贴", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
            menu.addItem(withTitle: "全选", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        }
        addMenu("显示") { menu in
            command(menu, "返回", #selector(goBack), "[")
            command(menu, "重新载入", #selector(reload), "r")
            menu.addItem(withTitle: "切换全屏", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "")
        }
        NSApp.mainMenu = main
    }

    // Only bring the installed Skydive composer forward after a user gesture.
    // No accessibility grants, synthetic keys, or automatic submission.
    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard ["openSkydive", "openInstagram"].contains(message.name), message.frameInfo.isMainFrame,
              let url = message.frameInfo.request.url, isLocal(url),
              ["/", "/index.html"].contains(url.path), message.webView === web else {
            replyHandler(nil, "请求来源不正确")
            return
        }
        if message.name == "openInstagram" {
            openInstagram()
            replyHandler(instagram != nil, nil)
            return
        }
        let id = "com.openai.sky.dive"
        if let app = NSRunningApplication.runningApplications(withBundleIdentifier: id).first,
           app.activate(options: [.activateAllWindows]) {
            replyHandler(true, nil)
            return
        }
        let bundled = URL(fileURLWithPath: "/Applications/ChatGPT.app/Contents/Resources/Skydive.app")
        guard Bundle(url: bundled)?.bundleIdentifier == id else {
            replyHandler(false, nil)
            return
        }
        NSWorkspace.shared.openApplication(at: bundled, configuration: .init()) { app, error in
            replyHandler(app != nil && error == nil, nil)
        }
    }

    private func isLocal(_ url: URL) -> Bool {
        guard let home else { return false }
        return url.scheme == home.scheme && url.host == home.host && url.port == home.port
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if url.absoluteString == "about:blank" || isLocal(url) {
            if isLocal(url), let filename = archiveFilename(url) {
                decisionHandler(.cancel)
                saveArchive(url, filename: filename)
            } else if action.shouldPerformDownload { decisionHandler(.download) }
            else if action.targetFrame == nil {
                decisionHandler(.cancel)
                webView.load(action.request)
            } else { decisionHandler(.allow) }
        } else {
            if action.navigationType == .linkActivated, ["http", "https"].contains(url.scheme ?? "") {
                NSWorkspace.shared.open(url)
            }
            decisionHandler(.cancel)
        }
    }

    private func archiveFilename(_ url: URL) -> String? {
        if url.path == "/api/library/archive",
           let category = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?
            .first(where: { $0.name == "category" })?.value,
           ["collage", "makeup", "template", "other"].contains(category) {
            return "startrail-\(category).json.gz"
        }
        let parts = url.pathComponents
        if parts.count == 5, parts[1] == "api", parts[2] == "tasks", parts[4] == "export",
           parts[3].range(of: "^task_[a-z0-9]+$", options: [.regularExpression, .caseInsensitive]) != nil {
            return "startrail-\(parts[3]).zip"
        }
        return nil
    }

    private func saveArchive(_ url: URL, filename: String) {
        let picker = NSSavePanel()
        picker.nameFieldStringValue = filename
        picker.canCreateDirectories = true
        picker.beginSheetModal(for: window) { [weak self] result in
            guard let self, result == .OK, let destination = picker.url else { return }
            URLSession.shared.downloadTask(with: url) { temporary, response, error in
                do {
                    if let error { throw error }
                    guard let temporary, let response = response as? HTTPURLResponse,
                          (200..<300).contains(response.statusCode) else {
                        throw URLError(.badServerResponse)
                    }
                    try self.moveDownload(temporary, to: destination)
                } catch {
                    DispatchQueue.main.async { self.presentDownloadError(error) }
                }
            }.resume()
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        let disposition = (response.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition") ?? ""
        decisionHandler(disposition.lowercased().hasPrefix("attachment") ? .download : .allow)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let picker = NSOpenPanel()
        picker.canChooseDirectories = parameters.allowsDirectories
        picker.canChooseFiles = true
        picker.allowsMultipleSelection = parameters.allowsMultipleSelection
        picker.beginSheetModal(for: window) { response in
            completionHandler(response == .OK ? picker.urls : nil)
        }
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let picker = NSSavePanel()
        picker.nameFieldStringValue = suggestedFilename
        picker.canCreateDirectories = true
        picker.beginSheetModal(for: window) { [weak self] result in
            guard let self, result == .OK, let destination = picker.url else {
                completionHandler(nil)
                return
            }
            let temporary = self.files.temporaryDirectory.appendingPathComponent(UUID().uuidString)
            self.downloads[download] = (temporary, destination)
            completionHandler(temporary)
        }
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let entry = downloads.removeValue(forKey: download) else { return }
        do {
            try moveDownload(entry.temporary, to: entry.destination)
        } catch {
            try? files.removeItem(at: entry.temporary)
            presentDownloadError(error)
        }
    }

    private func moveDownload(_ temporary: URL, to destination: URL) throws {
        if files.fileExists(atPath: destination.path) {
            _ = try files.replaceItemAt(destination, withItemAt: temporary)
        } else {
            try files.moveItem(at: temporary, to: destination)
        }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        guard let entry = downloads.removeValue(forKey: download) else { return }
        try? files.removeItem(at: entry.temporary)
        presentDownloadError(error)
    }

    private func presentDownloadError(_ error: Error) {
        let alert = NSAlert(error: error)
        alert.messageText = "未能保存下载文件"
        alert.beginSheetModal(for: window)
    }
}

let application = NSApplication.shared
let startrail = Startrail()
application.setActivationPolicy(.regular)
application.delegate = startrail
application.run()
