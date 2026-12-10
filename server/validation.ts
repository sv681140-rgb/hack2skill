import { z } from 'zod';
import { CAMPUS_ZONES, ITEM_CATEGORIES } from '../shared/locations.js';
import type { ItemCategory } from '../shared/types.js';

const validZoneIds = new Set(CAMPUS_ZONES.map((z) => z.id));
const validCategories = new Set<ItemCategory>(ITEM_CATEGORIES.map((c) => c.value));

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif'
]);

/**
 * Strips control characters and trims input text cleanly.
 */
export function sanitizeText(value: string): string {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
}

export const createReportSchema = z.object({
  kind: z.enum(['lost', 'found']),
  title: z
    .string()
    .transform(sanitizeText)
    .refine((v) => v.length >= 3 && v.length <= 120, 'Title must be between 3 and 120 characters.'),
  description: z
    .string()
    .transform(sanitizeText)
    .refine(
      (v) => v.length >= 10 && v.length <= 1500,
      'Description must be between 10 and 1500 characters.'
    ),
  category: z
    .string()
    .refine((v): v is ItemCategory => validCategories.has(v as ItemCategory), 'Invalid item category.'),
  locationZone: z
    .string()
    .refine((v) => validZoneIds.has(v), 'Please choose a valid campus location zone.'),
  locationDetail: z
    .string()
    .transform(sanitizeText)
    .refine(
      (v) => v.length >= 2 && v.length <= 200,
      'Specific location detail must be between 2 and 200 characters.'
    ),
  occurredAt: z
    .string()
    .refine((v) => !Number.isNaN(Date.parse(v)), 'Please provide a valid date and time.'),
  reporterName: z
    .string()
    .transform(sanitizeText)
    .refine((v) => v.length >= 2 && v.length <= 80, 'Reporter name must be between 2 and 80 characters.'),
  reporterContact: z
    .string()
    .transform(sanitizeText)
    .refine(
      (v) => v.length >= 5 && v.length <= 120,
      'Contact information must be between 5 and 120 characters.'
    ),
  secretDetails: z
    .string()
    .optional()
    .default('')
    .transform((v) => sanitizeText(v))
    .refine((v) => v.length <= 500, 'Secret verification details must be under 500 characters.')
});

export const verifyClaimSchema = z.object({
  claimantName: z
    .string()
    .transform(sanitizeText)
    .refine((v) => v.length >= 2 && v.length <= 80, 'Claimant name is required.'),
  claimantContact: z
    .string()
    .transform(sanitizeText)
    .refine((v) => v.length >= 5 && v.length <= 120, 'Claimant contact is required.'),
  answers: z
    .array(
      z.object({
        questionId: z.string().min(1).max(64),
        answer: z.string().transform(sanitizeText).refine((v) => v.length >= 1 && v.length <= 400)
      })
    )
    .min(1, 'At least one verification answer is required.')
    .max(5),
  additionalProof: z
    .string()
    .optional()
    .default('')
    .transform((v) => sanitizeText(v))
    .refine((v) => v.length <= 600, 'Additional proof must be under 600 characters.')
});

export const completeRecoverySchema = z.object({
  handoffCode: z
    .string()
    .transform(sanitizeText)
    .refine((v) => /^[A-Z0-9-]{4,20}$/.test(v), 'Valid handoff code is required.')
});

/**
 * Inspects file magic bytes to verify uploaded image buffers match an allowed image format.
 */
export function detectImageMimeFromBytes(buffer: Buffer): string | null {
  if (buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  // GIF: GIF87a or GIF89a
  const header6 = buffer.subarray(0, 6).toString('ascii');
  if (header6 === 'GIF87a' || header6 === 'GIF89a') {
    return 'image/gif';
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
}
