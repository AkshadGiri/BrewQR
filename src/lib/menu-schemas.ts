import { z } from "zod";

export const addOnInput = z.object({ id: z.string().optional(), groupName: z.string().trim().min(1).max(30), name: z.string().trim().min(1).max(40), pricePaise: z.number().int().min(0).max(500000), isActive: z.boolean().default(true) });

export const itemInput = z.object({
  categoryId: z.string().min(1),
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(240).default(""),
  pricePaise: z.number().int().min(100, "Price must be at least ₹1").max(10_000_000),
  imageUrl: z.string().trim().url().max(500).nullable().optional().or(z.literal("")),
  isVeg: z.boolean().default(true),
  isAvailable: z.boolean().default(true),
  isFeatured: z.boolean().default(false),
  prepMinutes: z.number().int().min(1).max(120).default(10),
  tags: z.array(z.string().trim().min(1).max(20)).max(5).default([]),
  addOns: z.array(addOnInput).max(30).default([]),
});
