// Single-purpose handoff for the signed macOS Skydive launcher.
// Never request permissions, read clipboard contents or send global keystrokes.
import AppKit
import ApplicationServices
import Security

func finish(_ result: String) -> Never { print(result); exit(0) }
func get(_ item: AXUIElement, _ name: String) -> CFTypeRef? {
    var v: CFTypeRef?
    guard AXUIElementCopyAttributeValue(item, name as CFString, &v) == .success else {return nil}
    return v
}
func text(_ item: AXUIElement, _ key: String) -> String? { get(item,key) as? String }
func elements(_ item: AXUIElement, _ key: String) -> [AXUIElement] {
    get(item,key) as? [AXUIElement] ?? []
}
func verified(_ pid: pid_t) -> Bool {
    var code: SecCode?
    var requirement: SecRequirement?
    let rule = "anchor apple generic and identifier \"com.openai.sky.dive\" and certificate leaf[subject.OU] = \"2DC432GLL2\""
    let attrs = [kSecGuestAttributePid as String: NSNumber(value:pid)] as CFDictionary
    guard SecCodeCopyGuestWithAttributes(nil,attrs,[],&code)==errSecSuccess, let code,
          SecRequirementCreateWithString(rule as CFString,[],&requirement)==errSecSuccess, let requirement else { return false }
    return SecCodeCheckValidity(code,[],requirement)==errSecSuccess
}
func descendants(_ item: AXUIElement, _ depth: Int = 0) -> [AXUIElement] {
    if depth >= 5 {return [item]}
    return [item] + elements(item,"AXChildren").prefix(16).flatMap { descendants($0,depth+1) }
}
func launcher(_ root: AXUIElement) -> AXUIElement? {
    let windows = elements(root,"AXWindows")
    let launchers=windows.filter {text($0,"AXTitle")=="Skydive Launcher"}
    guard launchers.count==1, let win=launchers.first else {return nil}
    for other in windows where !CFEqual(other,win) {
        if (get(other,"AXModal") as? Bool)==true || (get(other,"AXFocused") as? Bool)==true ||
           descendants(other).contains(where:{["AXButton","AXTextArea","AXTextField","AXSheet"].contains(text($0,"AXRole") ?? "")}) {return nil}
    }
    let tree = descendants(win)
    guard !tree.contains(where:{node in
        ["AXDescription","AXTitle","AXValue"].contains(where:{text(node,$0)=="Working"})
    }),
          tree.contains(where:{text($0,"AXRole")=="AXButton" && [text($0,"AXDescription"),text($0,"AXTitle")].contains("Speak to Skydive")}) else {return nil}
    let fields = tree.filter { text($0,"AXRole")=="AXTextArea" && text($0,"AXDescription")=="Instructions" }
    return fields.count == 1 ? fields.first : nil
}
func focused(_ app: AXUIElement, _ input: AXUIElement) -> Bool {
    guard let active = get(app,"AXFocusedUIElement") else {return false}
    return CFEqual(active,input)
}
let payload = FileHandle.standardInput.readDataToEndOfFile()
if String(data:payload,encoding:.utf8)=="changeCount" {finish("count "+String(NSPasteboard.general.changeCount))}
#if HANDOFF_TEST
let fixture = String(data:payload,encoding:.utf8) ?? ""
let diagnostic = fixture.range(of:"^星迹单次只读调研。仅在 Electron 星迹研究台「本轮结果」空框输入「星迹-[a-f0-9]{10} 受阻 联通测试」，不点导入，不访问其他应用、手机或网页，不授权、不付费，完成即停止。$",options:.regularExpression) != nil
#else
let diagnostic = false
#endif
let preflight = String(data:payload,encoding:.utf8)=="preflight"
guard payload.count < 8192, let task = String(data:payload,encoding:.utf8),
      (preflight || task.hasPrefix("星迹单次只读调研")), !task.contains("\n"), !task.contains("\r") else {finish("invalid")}
guard AXIsProcessTrusted() else {finish("permission")}
let apps=NSRunningApplication.runningApplications(withBundleIdentifier:"com.openai.sky.dive")
guard apps.count==1, let sky=apps.first, verified(sky.processIdentifier) else {finish("instance")}
let root=AXUIElementCreateApplication(sky.processIdentifier)
AXUIElementSetMessagingTimeout(root,1)
guard let field=launcher(root) else {finish("busy")}
guard text(field,"AXValue")=="" else {finish("draft")}
func liveMirror(_ failure:String="mirror") -> NSRunningApplication {
    let mirrors=NSRunningApplication.runningApplications(withBundleIdentifier:"com.apple.ScreenContinuity")
    guard mirrors.count==1, let mirror=mirrors.first, !mirror.isHidden,
          elements(AXUIElementCreateApplication(mirror.processIdentifier),"AXWindows").contains(where:{
              text($0,"AXIdentifier")=="iphone-mirroring-main" && (get($0,"AXMinimized") as? Bool)==false &&
              (get($0,"AXChildren") as? [AXUIElement])?.isEmpty==true
          }) else {finish(failure)}
    return mirror
}
if !diagnostic {
    let mirror=liveMirror()
    if preflight {finish("ready")}
    _ = mirror.activate(options:[])
}
Thread.sleep(forTimeInterval:0.25)
_ = sky.activate(options:[])
if let win=elements(root,"AXWindows").first(where:{text($0,"AXTitle")=="Skydive Launcher"}){
    _ = AXUIElementPerformAction(win,"AXRaise" as CFString)
}

_ = AXUIElementSetAttributeValue(field,"AXFocused" as CFString,kCFBooleanTrue)
for _ in 0..<10 {
    Thread.sleep(forTimeInterval:0.1)
    if focused(root,field) {break}
}
if !diagnostic { _ = liveMirror() }
guard focused(root,field), let target=launcher(root), CFEqual(target,field),
      text(field,"AXValue")=="" else {finish("focus")}
guard AXUIElementSetAttributeValue(field,"AXValue" as CFString,task as CFString) == .success else {finish("uncertain")}
Thread.sleep(forTimeInterval:0.3)
guard let checked=launcher(root), CFEqual(checked,field), focused(root,field),
      text(field,"AXValue")==task, !sky.isTerminated, verified(sky.processIdentifier) else {finish("uncertain")}
// Post to the verified process only, once. A cleared field is not a completion signal.
guard let down=CGEvent(keyboardEventSource:nil,virtualKey:36,keyDown:true),
      let up=CGEvent(keyboardEventSource:nil,virtualKey:36,keyDown:false) else {finish("uncertain")}
if !diagnostic { _ = liveMirror("uncertain") }
guard focused(root,field),text(field,"AXValue")==task else {finish("uncertain")}
let before=NSPasteboard.general.changeCount
down.flags=[]
up.flags=[]
down.postToPid(sky.processIdentifier)
up.postToPid(sky.processIdentifier)
Thread.sleep(forTimeInterval:0.5)
finish(text(field,"AXValue")=="" ? "submitted "+String(before) : "uncertain")
