/** Pieces more than one tool needs. */

import * as z from "zod/mini";
import type { Api } from "../api";
import { Refusal } from "../api";

const uploadedSchema = z.object({ images: z.array(z.object({ id: z.string(), preview: z.optional(z.string()) })) });

/** The photos field the shop maps holds a JSON list of PNG or JPEG data addresses, as PixelTrace fills it. */
export function photosFromField(value: string | undefined): string[] {
  if (!value?.trim()) return [];
  let list: string[] | null = null;

  try {
    list = z.array(z.string().check(z.startsWith("data:image/"))).parse(JSON.parse(value));
  } catch {
    list = null;
  }

  const parsed = list ? { success: true as const, data: list } : { success: false as const };

  if (!parsed.success) throw new Refusal("The photos field does not hold a list of photos.", "Fill photos with PixelTrace, or leave the photos pair out of read.", "PHOTOS_FIELD", 0);

  return parsed.data;
}

/** Uploads photos for Orbit or Safeguard, and answers their ids. */
export async function uploadPhotos(api: Api, sources: Array<string | File>, signal?: AbortSignal): Promise<string[]> {
  if (sources.length === 0) return [];
  const form = new FormData();

  for (const [index, source] of sources.entries()) {
    let file: Blob = source instanceof File ? source : new Blob();

    if (!(source instanceof File)) {
      const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(source);

      if (!match) throw new Refusal("A photo in the photos field is not a PNG, JPEG or WebP data address.", "Fill photos with PixelTrace, or upload the photo again, then try again.", "PHOTOS_FIELD", 0);

      try {
        const bytes = Uint8Array.from(atob(match[2]), (character) => character.charCodeAt(0));
        file = new Blob([bytes], { type: match[1] });
      } catch {
        throw new Refusal("A photo in the photos field has damaged encoded data.", "Fill photos with PixelTrace, or upload the photo again, then try again.", "PHOTOS_FIELD", 0);
      }
    }

    form.append("photos", file, source instanceof File ? source.name : `photo-${index + 1}.jpg`);
  }

  const uploaded = await api.upload("images", form, uploadedSchema, signal);

  return uploaded.images.map((image) => image.id);
}

/** Tone for a Safeguard verdict, by what it means rather than what the shop calls it. */
export function toneFor(meaning: string): "good" | "warn" | "bad" {
  return meaning === "pass" ? "good" : meaning === "block" ? "bad" : "warn";
}
