import Foundation
import RNSentry
import Sentry

/// Starts Sentry before React Native and the HealthKit launch observers, so a crash in a background wake is
/// reported, and strips native crash reports, which never pass through JavaScript. `scrubEvent.ts` applies the
/// same rules to JavaScript errors, so change both together.
enum CompoundCrashReporting {
  private static let removed = "[removed]"
  /// The values each field may hold, not only the fields, because any code can set these with its own text or
  /// numbers. A value that doesn't fit is left out.
  private static let keptTags = [
    "event.origin": "ios|javascript",
    "event.environment": "native|javascript",
  ]
  private static let keptContext: [String: [String: String]] = [
    "device": [
      "model": #"(?:iPhone|iPad)\d{1,2},\d{1,2}"#,
      "model_id": #"simulator|[A-Z]\d{1,3}[a-z]{0,2}AP"#,
      "family": "iOS|iPadOS",
      "arch": "arm64e?|x86_64",
      "simulator": "true|false|0|1",
    ],
    "os": [
      "name": "iOS|iPadOS",
      "version": #"\d{1,2}(?:\.\d{1,2}){1,2}"#,
      "build": #"\d{2}[A-Z]\d{1,5}[a-z]?"#,
    ],
    "app": [
      "app_version": #"\d{1,2}\.\d{1,2}\.\d{1,2}"#,
      "app_build": #"\d{1,3}"#,
      "in_foreground": "true|false|0|1",
    ],
  ]

  /// Named one by one, because any code can raise an exception with its own text as the name.
  private static let knownTypes: Set<String> = [
    "CompoundTestCrash", "C++ Exception", "Mach Exception", "Signal Exception", "NSException",
    "NSDestinationInvalidException", "NSFileHandleOperationException", "NSGenericException",
    "NSInternalInconsistencyException", "NSInvalidArgumentException", "NSMallocException",
    "NSObjectInaccessibleException", "NSObjectNotAvailableException", "NSRangeException",
    "NSUnknownKeyException", "RCTFatalException", "UIViewControllerHierarchyInconsistency",
    "_HKObjectValidationFailureException",
    "EXC_ARITHMETIC", "EXC_BAD_ACCESS", "EXC_BAD_INSTRUCTION", "EXC_BREAKPOINT", "EXC_CRASH",
    "EXC_GUARD", "EXC_RESOURCE", "EXC_SOFTWARE", "EXC_SYSCALL",
    "SIGABRT", "SIGBUS", "SIGFPE", "SIGILL", "SIGPIPE", "SIGSEGV", "SIGSYS", "SIGTERM", "SIGTRAP",
  ]

  static func start() {
    let info = Bundle.main.infoDictionary ?? [:]
    guard let dsn = info["CompoundSentryDsn"] as? String, !dsn.isEmpty,
      let environment = info["CompoundSentryEnvironment"] as? String, !environment.isEmpty
    else {
      return
    }

    // The steps inside `RNSentrySDK.start(configureOptions:)`, which crashes at launch when the app has no
    // `sentry.options.json`: it passes nil options to its closure.
    let options = Options()
    RNSentryStart.update(withReactDefaults: options)

    options.dsn = dsn
    options.environment = environment
    options.dist = info["CFBundleVersion"] as? String
    options.sendDefaultPii = false
    options.maxBreadcrumbs = 0
    options.beforeBreadcrumb = { _ in nil }
    // Drops every attachment. `beforeSendWithHint` could too, but it replaces the `beforeSend` React Native
    // wraps, which drops the native copy of a JavaScript crash.
    options.maxAttachmentSize = 0
    options.attachScreenshot = false
    options.attachViewHierarchy = false
    options.sessionReplay.sessionSampleRate = 0
    options.sessionReplay.onErrorSampleRate = 0
    options.enableSwizzling = false
    options.enableDataSwizzling = false
    options.enableAutoBreadcrumbTracking = false
    options.enableNetworkBreadcrumbs = false
    options.enableNetworkTracking = false
    options.enableCaptureFailedRequests = false
    options.enableAutoSessionTracking = false
    options.enableWatchdogTerminationTracking = false
    options.enableAppHangTracking = false
    options.enableAutoPerformanceTracing = false
    options.enableUIViewControllerTracing = false
    options.enableUserInteractionTracing = false
    options.enableFileIOTracing = false
    options.enableCoreDataTracing = false
    options.enablePreWarmedAppStartTracing = false
    options.enableMetricKit = false
    options.enableMetrics = false
    options.beforeSendMetric = { _ in nil }
    options.enableLogs = false
    options.beforeSendLog = { _ in nil }
    options.sendClientReports = false
    options.beforeSend = { scrub($0) }

    RNSentryStart.update(withReactFinals: options)
    RNSentryStart.start(options: options)
  }

  private static func scrub(_ event: Event) -> Event? {
    event.user = nil
    event.request = nil
    event.breadcrumbs = nil
    event.extra = nil
    event.message = nil
    event.error = nil
    event.logger = nil
    event.modules = nil
    event.serverName = nil
    event.transaction = nil
    event.fingerprint = nil
    event.tags = event.tags?.filter { fits($0.value, keptTags[$0.key]) }

    var context: [String: [String: Any]] = [:]
    for (name, fields) in keptContext {
      let kept = event.context?[name]?.filter { fits($0.value, fields[$0.key]) } ?? [:]
      if !kept.isEmpty {
        context[name] = kept
      }
    }
    event.context = context

    for exception in event.exceptions ?? [] {
      if !knownTypes.contains(exception.type ?? "") {
        exception.type = "Error"
      }
      exception.value = removed
      exception.module = nil
      exception.mechanism?.desc = nil
      exception.mechanism?.data = nil
      exception.mechanism?.helpLink = nil
      exception.mechanism?.meta = nil
      scrub(exception.stacktrace)
    }
    for thread in event.threads ?? [] {
      thread.name = nil
      scrub(thread.stacktrace)
    }
    scrub(event.stacktrace)
    for image in event.debugMeta ?? [] {
      image.codeFile = lastPathComponent(image.codeFile)
    }
    return event
  }

  private static func scrub(_ stacktrace: SentryStacktrace?) {
    guard let stacktrace else {
      return
    }
    stacktrace.registers = [:]
    for frame in stacktrace.frames {
      frame.fileName = lastPathComponent(frame.fileName)
      frame.package = lastPathComponent(frame.package)
      frame.module = nil
      frame.vars = nil
      frame.contextLine = nil
      frame.preContext = nil
      frame.postContext = nil
    }
  }

  private static func fits(_ value: Any, _ pattern: String?) -> Bool {
    guard let pattern else {
      return false
    }
    return String(describing: value)
      .range(of: "\\A(?:" + pattern + ")\\z", options: .regularExpression) != nil
  }

  private static func lastPathComponent(_ path: String?) -> String? {
    path.map { ($0 as NSString).lastPathComponent }
  }
}
