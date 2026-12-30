Pod::Spec.new do |s|
  s.name           = 'CrashReporting'
  s.version        = '1.0.0'
  s.summary        = 'Tells JavaScript whether native crash reporting is on'
  s.description    = 'Reads the crash reporting settings the app was built with, and crashes on purpose in internal builds'
  s.license        = 'MIT'
  s.author         = 'Compound'
  s.homepage       = 'https://github.com/pratham124/compound'
  s.platforms      = {
    :ios => '16.4'
  }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/pratham124/compound.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  # Not CompoundCrashReporting.swift: only the app target can find Sentry's framework, so the config plugin puts it there.
  s.source_files = "CrashReportingModule.swift"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
