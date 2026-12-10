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

export const registerSchema = z
  .object({
    fullName: z
      .string()
      .transform(sanitizeText)
      .refine((v) => v.length >= 2 && v.length <= 80, 'Full name must be 2–80 characters.'),
    collegeEmail: z
      .string()
      .transform((v) => sanitizeText(v).toLowerCase())
      .refine((v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Enter a valid college email address.'),
    studentId: z
      .string()
      .transform(sanitizeText)
      .refine((v) => /^[A-Za-z0-9_-]{3,32}$/.test(v), 'Student ID must be 3–32 alphanumeric characters.'),
    mobileNumber: z
      .string()
      .transform(sanitizeText)
      .refine((v) => /^[+\d][\d\s-]{7,18}$/.test(v), 'Enter a valid mobile number.'),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters.')
      .max(128, 'Password must be at most 128 characters.'),
    confirmPassword: z.string()
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Password and confirm password do not match.',
    path: ['confirmPassword']
  });

export const loginSchema = z.object({
  collegeEmail: z
    .string()
    .transform((v) => sanitizeText(v).toLowerCase())
    .refine((v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Enter a valid email address.'),
  password: z.string().min(1, 'Password is required.')
});

export const otpRequestSchema = z.object({
  channel: z.enum(['email', 'sms']),
  target: z.string().transform(sanitizeText).refine((v) => v.length >= 5 && v.length <= 120),
  purpose: z.enum(['login', 'password_reset']).default('login')
});

export const otpVerifyResetSchema = z
  .object({
    channel: z.enum(['email', 'sms']),
    target: z.string().transform(sanitizeText),
    otpCode: z.string().regex(/^\d{6}$/, 'OTP must be a 6-digit code.'),
    newPassword: z.string().min(8).max(128),
    confirmPassword: z.string()
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword']
  });

export const createReportSchema = z.object({
  kind: z.enum(['lost', 'found']),
  title: z
    .string()
    .transform(sanitizeText)
    .refine((v) => v.length >= 3 && v.length <= 120, 'Item name must be 3–120 characters.'),
  description: z
    .string()
    .transform(sanitizeText)
    .refine((v) => v.length >= 10 && v.length <= 1500, 'Description must be 10–1500 characters.'),
  category: z
    .string()
    .refine((v): v is ItemCategory => validCategories.has(v as ItemCategory), 'Invalid item category.'),
  color: z
    .string()
    .transform(sanitizeText)
    .refine((v) => v.length >= 2 && v.length <= 60, 'Color is required (2–60 characters).'),
  brand: z
    .string()
    .optional()
    .default('')
    .transform((v) => sanitizeText(v))
    .refine((v) => v.length <= 60, 'Brand must be at most 60 characters.'),
  locationZone: z
    .string()
    .refine((v) => validZoneIds.has(v), 'Please choose a valid campus location zone.'),
  locationDetail: z
    .string()
    .transform(sanitizeText)
    .refine((v) => v.length >= 2 && v.length <= 200, 'Exact location detail must be 2–200 characters.'),
  occurredAt: z
    .string()
    .refine((v) => !Number.isNaN(Date.parse(v)), 'Please provide a valid date and approximate time.'),
  contactPreference: z.enum(['in_app', 'email', 'phone']).default('in_app'),
  secretDetails: z
    .string()
    .optional()
    .default('')
    .transform((v) => sanitizeText(v))
    .refine((v) => v.length <= 500, 'Private verification clues must be under 500 characters.')
});

export const verifyClaimSchema = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.string().min(1).max(64),
        answer: z
          .string()
          .transform(sanitizeText)
          .refine((v) => v.length >= 1 && v.length <= 400, 'Answer cannot be empty.')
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

export const adminDecisionSchema = z.object({
  adminNotes: z
    .string()
    .optional()
    .default('')
    .transform((v) => sanitizeText(v))
    .refine((v) => v.length <= 500, 'Admin notes must be under 500 characters.')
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

  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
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
  const header6 = buffer.subarray(0, 6).toString('ascii');
  if (header6 === 'GIF87a' || header6 === 'GIF89a') {
    return 'image/gif';
  }
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
}
