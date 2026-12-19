import { z } from "zod";

export const updateUserSchema = z.object({
  name: z.string().trim().min(2).max(100),
});

export const updatePreferencesSchema = z.object({
  theme: z.enum(["light", "dark", "system"]).optional(),
  audioDescriptionsEnabled: z.boolean().optional(),
  autoPlayDescriptions: z.boolean().optional(),
  voiceId: z.string().trim().min(1).max(64).optional(),
  speechRate: z.number().min(0.5).max(2.0).optional(),
  descriptionVolume: z.number().min(0).max(1).optional(),
  verbosity: z.enum(["concise", "standard", "detailed"]).optional(),
  highContrast: z.boolean().optional(),
  reducedMotion: z.boolean().optional(),
  fontSize: z.enum(["normal", "large", "xlarge"]).optional(),
  emailNotifications: z.boolean().optional(),
  processingAlerts: z.boolean().optional(),
});
