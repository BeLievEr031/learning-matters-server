import { z } from 'zod';

/** POST /students/me/devices */
export const registerDeviceSchema = z.object({
  token: z
    .string()
    .trim()
    .max(200)
    .regex(/^Expo(nent)?PushToken\[[^\]]+\]$/, 'token must be an Expo push token'),
  platform: z.enum(['android', 'ios', 'web']),
});

/** DELETE /students/me/devices (the token goes in the body; it contains brackets). */
export const removeDeviceSchema = registerDeviceSchema.pick({ token: true });

/** GET /students/me/notifications and /students/me/progress */
export const tzQuerySchema = z.object({
  tz: z.coerce.number().int().min(-720).max(840).default(0),
});

export type RegisterDeviceInput = z.infer<typeof registerDeviceSchema>;
export type RemoveDeviceInput = z.infer<typeof removeDeviceSchema>;
export type TzQuery = z.infer<typeof tzQuerySchema>;
