import ExpoModulesCore

public class CrashReportingModule: Module {
  public func definition() -> ModuleDefinition {
    Name("CrashReporting")

    Function("config") { () -> [String: String]? in
      reportingConfig()
    }

    // On the next run loop turn, because Expo catches an exception thrown inside the function and hands it to
    // JavaScript as an ordinary error.
    Function("crashWithReason") { (reason: String) -> Void in
      guard let environment = reportingConfig()?["environment"],
        ["internal", "development"].contains(environment)
      else {
        return
      }
      DispatchQueue.main.async {
        NSException(name: NSExceptionName("CompoundTestCrash"), reason: reason).raise()
      }
    }
  }
}

private func reportingConfig() -> [String: String]? {
  let info = Bundle.main.infoDictionary ?? [:]
  guard let dsn = info["CompoundSentryDsn"] as? String, !dsn.isEmpty,
    let environment = info["CompoundSentryEnvironment"] as? String, !environment.isEmpty,
    let id = info["CFBundleIdentifier"] as? String,
    let version = info["CFBundleShortVersionString"] as? String,
    let build = info["CFBundleVersion"] as? String
  else {
    return nil
  }
  // The release is spelled the way Sentry's iOS SDK names it, so native and JavaScript reports share one.
  return [
    "dsn": dsn, "environment": environment, "release": "\(id)@\(version)+\(build)", "dist": build,
  ]
}
