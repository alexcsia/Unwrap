import { z } from "../openapi/zod";

export const createUserSchema = z.object({
  email: z.email().max(254).toLowerCase().trim(),
  displayName: z
    .string()
    .min(3)
    .max(30)
    .regex(
      /^[a-zA-Z0-9]+$/,
      "Display name can only contain letters and numbers",
    ),
  password: z.string().min(8).max(72),
});

export const patchUserProfile = z.object({
  email: z.email().max(254).toLowerCase().trim(),
  username: z
    .string()
    .min(3)
    .max(30)
    .regex(/^[a-zA-Z0-9]+$/, "Username can only contain letters and numbers"),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required"),
    newPassword: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .max(72, "Password must not exceed 72 characters"),
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: "New password must be different from current password",
    path: ["newPassword"],
  });
