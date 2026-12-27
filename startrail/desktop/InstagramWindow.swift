import AppKit
import LocalAuthentication
import WebKit

// Separate from the workbench. There is no localhost JavaScript bridge on this view.
final class InstagramWindow: NSObject, NSWindowDelegate, WKNavigationDelegate {
    private let keychain = InstagramKeychain()
    private let store: WKWebsiteDataStore
    private let window: NSWindow
    private let notice = NSTextField(wrappingLabelWithString: "")
    private var browser: WKWebView?
    private var authentication: LAContext?
    private var clearing = false
    private let advice = "验证码只在下方 Instagram 官方页面填写。输入密码或验证码前请暂停 Skydive。"

    init(profile: UUID) {
        if #available(macOS 14.0, *) { store = WKWebsiteDataStore(forIdentifier: profile) }
        else { store = .default() }
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 920, height: 770),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable],
                          backing: .buffered, defer: false)
        super.init()
        window.title = "星迹 · Instagram 账号"
        window.isReleasedWhenClosed = false
        window.minSize = NSSize(width: 670, height: 490)
        window.delegate = self
        if let area = NSScreen.main?.visibleFrame {
            window.setContentSize(NSSize(width: min(920, area.width - 28), height: min(770, area.height - 54)))
        }
        window.center()
        let title = NSTextField(labelWithString: "www.instagram.com")
        title.font = .systemFont(ofSize: 13, weight: .semibold)
        let bar = NSStackView(views: [
            title,
            NSButton(title: "首页", target: self, action: #selector(home)),
            NSButton(title: "登录页", target: self, action: #selector(login)),
            NSButton(title: "保存账号", target: self, action: #selector(save)),
            NSButton(title: "钥匙串填充", target: self, action: #selector(fill)),
            NSButton(title: "清除本机账号", target: self, action: #selector(forget))
        ])
        bar.orientation = .horizontal
        bar.spacing = 8
        bar.setCustomSpacing(20, after: title)
        notice.font = .systemFont(ofSize: 12)
        notice.textColor = .secondaryLabelColor
        notice.maximumNumberOfLines = 2
        let content = window.contentView!
        for item in [bar as NSView, notice] {
            item.translatesAutoresizingMaskIntoConstraints = false
            content.addSubview(item)
        }
        NSLayoutConstraint.activate([
            bar.topAnchor.constraint(equalTo: content.topAnchor, constant: 12),
            bar.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 16),
            notice.leadingAnchor.constraint(equalTo: bar.leadingAnchor),
            notice.topAnchor.constraint(equalTo: bar.bottomAnchor, constant: 7),
            notice.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -16)
        ])
    }

    func show() {
        window.makeKeyAndOrderFront(nil)
        if browser == nil && !clearing { createBrowser() }
    }

    private func createBrowser() {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = store
        let page = WKWebView(frame: .zero, configuration: config)
        let content = window.contentView!
        page.navigationDelegate = self
        page.translatesAutoresizingMaskIntoConstraints = false
        content.addSubview(page)
        NSLayoutConstraint.activate([
            page.topAnchor.constraint(equalTo: notice.bottomAnchor, constant: 12),
            page.leadingAnchor.constraint(equalTo: content.leadingAnchor),
            page.trailingAnchor.constraint(equalTo: content.trailingAnchor),
            page.bottomAnchor.constraint(equalTo: content.bottomAnchor)
        ])
        browser = page
        notice.stringValue = advice
        home()
    }

    private func discardPage() {
        authentication?.invalidate()
        authentication = nil
        browser?.stopLoading()
        browser?.navigationDelegate = nil
        browser?.removeFromSuperview()
        browser = nil
    }

    func windowWillClose(_ notification: Notification) { discardPage() }
    @objc private func home() { browser?.load(URLRequest(url: InstagramOrigin.home)) }
    @objc private func login() { browser?.load(URLRequest(url: InstagramOrigin.login)) }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard !action.shouldPerformDownload, let frame = action.targetFrame,
              let url = action.request.url else { decisionHandler(.cancel); return }
        if !frame.isMainFrame {
            decisionHandler(url.scheme == "https" || url.absoluteString == "about:blank" ? .allow : .cancel)
            return
        }
        guard InstagramOrigin.allows(url) else {
            notice.stringValue = "已阻止离开 Instagram 官网。请使用 Instagram 账号登录。"
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        notice.stringValue = advice
        guard let url = webView.url else { return }
        if url.path.contains("/challenge") || url.path.contains("/two_factor") {
            notice.stringValue = "请先停止 Skydive，再在下方 Instagram 的验证框中输入验证码。验证后回到星迹继续本轮。"
        } else if InstagramOrigin.canFill(url) {
            // Check the shape of the form, never its contents, before offering autofill.
            webView.callAsyncJavaScript(Self.fillLogin, arguments: ["probe": true],
                                        in: nil, in: .defaultClient) { [weak self] result in
                guard let self, self.browser === webView, url == webView.url else { return }
                if case .success(let value) = result, value as? Bool == true {
                    self.notice.stringValue = "已识别官网登录框。可用「钥匙串填充」。输入密码或验证码前请停止 Skydive。"
                }
            }
        }
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled {
            notice.stringValue = "暂时无法加载 Instagram。请检查网络，点「登录页」重试。"
        }
    }

    private func authorize(_ reason: String, then: @escaping () -> Void) {
        guard authentication == nil, !clearing else { return }
        let context = LAContext()
        authentication = context
        context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { [weak self] ok, _ in
            DispatchQueue.main.async {
                guard let self, self.authentication === context else { return }
                self.authentication = nil
                guard ok && self.window.isVisible else {
                    self.notice.stringValue = "未通过本机验证，未执行操作。"
                    return
                }
                then()
            }
        }
    }

    private func explain(_ error: Error) {
        notice.stringValue = (error as? InstagramKeychain.Failure)?.message ?? "无法使用已保存账号。请在官网手动登录。"
    }

    @objc private func save() {
        guard !clearing, authentication == nil, window.attachedSheet == nil else { return }
        let alert = NSAlert()
        alert.messageText = "将 Instagram 账号保存到本机钥匙串"
        alert.informativeText = "每台 Mac 的当前系统用户保存一个账号，再次保存会替换旧记录。这里不提交登录，也不接收验证码。请先停止 Skydive。"
        let name = NSTextField()
        let password = NSSecureTextField()
        name.placeholderString = "用户名、手机号或邮箱"
        password.placeholderString = "Instagram 密码"
        let fields = NSStackView(views: [name, password])
        fields.orientation = .vertical
        fields.alignment = .leading
        fields.spacing = 12
        fields.frame = NSRect(x: 0, y: 0, width: 340, height: 74)
        for field in [name, password] {
            field.widthAnchor.constraint(equalToConstant: 340).isActive = true
            field.heightAnchor.constraint(equalToConstant: 30).isActive = true
            field.controlSize = .large
        }
        fields.layoutSubtreeIfNeeded()
        alert.accessoryView = fields
        alert.addButton(withTitle: "保存到钥匙串")
        alert.addButton(withTitle: "取消")
        alert.window.initialFirstResponder = name
        name.nextKeyView = password
        alert.beginSheetModal(for: window) { [weak self] result in
            defer { name.stringValue = ""; password.stringValue = "" }
            guard let self, result == .alertFirstButtonReturn else { return }
            let username = name.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !username.isEmpty, !password.stringValue.isEmpty else {
                self.notice.stringValue = "账号和密码均不能为空，未更改保存记录。"
                return
            }
            let account = InstagramAccount(username: username, password: password.stringValue)
            self.authorize("将 Instagram 账号保存到这台 Mac 的钥匙串") {
                do {
                    try self.keychain.save(account)
                    self.notice.stringValue = "已保存。打开登录页后点「钥匙串填充」，登录和验证码由你在官网确认。"
                } catch { self.explain(error) }
            }
        }
    }

    @objc private func fill() {
        guard let page = browser, let url = page.url, InstagramOrigin.canFill(url), !page.isLoading else {
            notice.stringValue = "请先打开 Instagram 登录页并等待加载完成。验证码请直接在官网填写。"
            return
        }
        authorize("将保存的账号和密码填入 www.instagram.com，由你确认登录") { [self] in
            guard page === self.browser, page.url == url, !page.isLoading else {
                self.notice.stringValue = "页面已变化，未执行填充。"
                return
            }
            do {
                let saved = try self.keychain.read()
                page.callAsyncJavaScript(Self.fillLogin, arguments: ["probe":false, "account":saved.username, "secret":saved.password],
                    in: nil, in: .defaultClient) { [weak self] result in
                    guard let self, self.browser === page else { return }
                    if case .success(let value) = result, value as? Bool == true {
                        self.notice.stringValue = "已填入账号和密码。请自行确认登录，在 Instagram 官方页面填写验证码。"
                    } else {
                        self.notice.stringValue = "没有识别到官网登录表单。请点「登录页」或手动登录。"
                    }
                }
            } catch { self.explain(error) }
        }
    }

    // Runs in an isolated WebKit world, main frame only. Never read field values or submit.
    static let fillLogin = """
    if (window !== top || !['https://www.instagram.com','https://instagram.com'].includes(location.origin)
        || !['/', '/accounts/login', '/accounts/login/'].includes(location.pathname)) return false;
    const visible = e => e && !e.disabled && !e.readOnly && e.getClientRects().length > 0;
    const pass = [...document.querySelectorAll('input[type=password]')].filter(visible);
    if (pass.length !== 1 || pass[0].autocomplete === 'new-password') return false;
    const root = pass[0].form || document;
    if (root.action && new URL(root.action, location.href).origin !== location.origin) return false;
    const names = [...root.querySelectorAll('input[name=username],input[name=email],input[autocomplete=username]')].filter(visible);
    if (names.length !== 1 || !['email','text','tel'].includes(names[0].type)) return false;
    if ([...document.querySelectorAll('input[autocomplete=one-time-code]')].some(visible)) return false;
    if (probe) return true;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    for (const [field,value] of [[names[0],account],[pass[0],secret]]) {
      set.call(field,value);
      field.dispatchEvent(new Event('input',{bubbles:true}));
      field.dispatchEvent(new Event('change',{bubbles:true}));
    }
    return true;
    """

    @objc private func forget() {
        guard !clearing, authentication == nil, window.attachedSheet == nil else { return }
        let alert = NSAlert()
        alert.messageText = "清除本机 Instagram 账号？"
        alert.informativeText = "删除星迹保存的账号密码和此窗口的登录状态。不会删除 Instagram 账号、研究项目或其他浏览器中的登录记录。"
        alert.addButton(withTitle: "取消")
        alert.addButton(withTitle: "清除本机记录")
        alert.beginSheetModal(for: window) { [weak self] result in
            guard let self, result == .alertSecondButtonReturn else { return }
            self.authorize("清除星迹保存的 Instagram 账号和登录状态") {
                do { try self.keychain.remove() } catch { self.explain(error); return }
                self.clearing = true
                self.discardPage()
                self.notice.stringValue = "正在清除本机记录…"
                self.store.removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast) {
                    self.clearing = false
                    if self.window.isVisible {
                        self.createBrowser()
                        self.notice.stringValue = "本机保存的账号和此窗口的登录状态已清除。"
                    }
                }
            }
        }
    }
}
