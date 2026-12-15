// Item 78: the photo's file line is built from the shared limits (decision 48), never typed by hand.
import { PROFILE_PHOTO } from "@vera/shared";
import { describe, expect, it } from "vitest";

import { PHOTO_ACCEPT, PHOTO_RULES } from "./photo";

describe("photo rules text (item 78)", () => {
  it("reads the type, size and pixel limits from PROFILE_PHOTO", () => {
    expect(PHOTO_RULES).toBe("JPG or PNG · up to 2 MB · at least 400 × 400 px");
    const types = Object.values(PROFILE_PHOTO.TYPES).map((extension) => extension.toUpperCase()).join(" or ");
    expect(PHOTO_RULES).toBe(
      `${types} · up to ${PROFILE_PHOTO.MAX_BYTES / (1024 * 1024)} MB · at least ${PROFILE_PHOTO.MIN_PIXELS} × ${PROFILE_PHOTO.MIN_PIXELS} px`,
    );
    expect(PHOTO_ACCEPT).toBe("image/jpeg,image/png");
  });
});
