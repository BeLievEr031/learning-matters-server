import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app.js';
import { AppConfigService } from './app-config.service.js';
import { env } from '../../config/env.js';

describe('student app config', () => {
  it('is public and cacheable', async () => {
    const res = await request(createApp()).get('/api/v1/app/config');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toContain('max-age=60');
    expect(res.body).toMatchObject({
      data: { minVersion: '0.0.0', maintenance: { active: false } },
    });
  });

  it('reports maintenance and versions from settings', () => {
    const service = new AppConfigService({
      ...env,
      STUDENT_APP_MIN_VERSION: '1.2.0',
      STUDENT_APP_LATEST_VERSION: '1.3.0',
      STUDENT_APP_MAINTENANCE: true,
      STUDENT_APP_MAINTENANCE_MESSAGE: 'Back at 6 pm',
    });
    expect(service.getStudentAppConfig()).toMatchObject({
      minVersion: '1.2.0',
      latestVersion: '1.3.0',
      maintenance: { active: true, message: 'Back at 6 pm' },
    });
  });
});
