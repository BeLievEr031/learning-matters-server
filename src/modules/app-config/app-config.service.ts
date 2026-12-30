import { env } from '../../config/env.js';

/** What the student app checks at launch, before login. */
export interface StudentAppConfig {
  /** Older apps must update before they can be used. */
  minVersion: string;
  /** Newer than the running app: the app may suggest updating. */
  latestVersion: string | null;
  maintenance: { active: boolean; message: string | null };
  storeUrl: string;
}

export class AppConfigService {
  constructor(private readonly config: typeof env = env) {}

  getStudentAppConfig(): StudentAppConfig {
    return {
      minVersion: this.config.STUDENT_APP_MIN_VERSION,
      latestVersion: this.config.STUDENT_APP_LATEST_VERSION ?? null,
      maintenance: {
        active: this.config.STUDENT_APP_MAINTENANCE,
        message: this.config.STUDENT_APP_MAINTENANCE_MESSAGE ?? null,
      },
      storeUrl: this.config.STUDENT_APP_STORE_URL,
    };
  }
}

export const appConfigService = new AppConfigService();
