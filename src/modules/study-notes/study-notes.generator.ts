import fs from 'node:fs/promises';
import { GoogleGenAI, createPartFromBase64, createPartFromUri, type Part } from '@google/genai';
import { env } from '../../config/env.js';
import { logger } from '../../lib/logger.js';
import { AppError, InternalServerError } from '../../lib/app-error.js';

/** Study notes are always generated with Gemini 2.5 Flash. */
export const STUDY_NOTES_MODEL = 'gemini-2.5-flash';

/** Above this size files go through the Gemini Files API instead of inline base64 (20MB request cap). */
const INLINE_FILE_LIMIT_BYTES = 15 * 1024 * 1024;

/** MIME types Gemini can read directly as document/image input. */
export const GEMINI_SUPPORTED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'text/plain',
]);

export interface StudyNotesAttachment {
  path: string;
  mimeType: string;
  size: number;
}

export interface GenerateStudyNotesRequest {
  prompt: string;
  attachment?: StudyNotesAttachment | undefined;
}

export class ServiceUnavailableError extends AppError {
  constructor(message = 'Service unavailable', details?: unknown) {
    super(message, 503, 'SERVICE_UNAVAILABLE', details);
  }
}

export class StudyNotesGenerator {
  private client: GoogleGenAI | null = null;

  private getClient(): GoogleGenAI {
    if (!env.GEMINI_API_KEY) {
      throw new ServiceUnavailableError(
        'AI note generation is not configured (GEMINI_API_KEY missing)',
      );
    }
    this.client ??= new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
    return this.client;
  }

  async generate({ prompt, attachment }: GenerateStudyNotesRequest): Promise<string> {
    const ai = this.getClient();
    const parts: Part[] = [];
    let uploadedFileName: string | undefined;

    try {
      if (attachment) {
        if (attachment.size <= INLINE_FILE_LIMIT_BYTES) {
          const data = await fs.readFile(attachment.path);
          parts.push(createPartFromBase64(data.toString('base64'), attachment.mimeType));
        } else {
          const uploaded = await ai.files.upload({
            file: attachment.path,
            config: { mimeType: attachment.mimeType },
          });
          if (!uploaded.uri || !uploaded.name) {
            throw new InternalServerError('Failed to upload material to Gemini');
          }
          uploadedFileName = uploaded.name;
          parts.push(createPartFromUri(uploaded.uri, uploaded.mimeType ?? attachment.mimeType));
        }
      }
      parts.push({ text: prompt });

      const response = await ai.models.generateContent({
        model: STUDY_NOTES_MODEL,
        contents: [{ role: 'user', parts }],
        config: { temperature: 0.4 },
      });

      const text = response.text?.trim();
      if (!text) {
        const finishReason = response.candidates?.[0]?.finishReason;
        throw new InternalServerError('AI model returned empty study notes', { finishReason });
      }
      return text;
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      logger.error({ err }, 'Gemini study notes generation failed');
      throw new ServiceUnavailableError('Failed to generate study notes. Please try again later.');
    } finally {
      if (uploadedFileName) {
        ai.files.delete({ name: uploadedFileName }).catch((err: unknown) => {
          logger.warn({ err, file: uploadedFileName }, 'Failed to delete Gemini temp file');
        });
      }
    }
  }
}

export const studyNotesGenerator = new StudyNotesGenerator();
