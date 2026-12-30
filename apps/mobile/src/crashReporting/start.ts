import { startCrashReporting } from './crashReporting.ts';
import { crashReporting, facts } from './deviceCrashReporting.ts';

startCrashReporting({ reporting: crashReporting, facts });
