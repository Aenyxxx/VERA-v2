// Decision 48: withPhotoUrls turns each row's photoPath into photoUrl for the HR lists and the printable endorsement.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/db/pool.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../src/lib/supabaseAdmin.js", () => ({ supabaseAdmin: { auth: { getUser: vi.fn() } } }));
vi.mock("../src/lib/storage.js", () => ({
  uploadFile: vi.fn(),
  removeFiles: vi.fn(),
  signedUrl: vi.fn(),
  signedUrls: vi.fn(),
}));

const storage = await import("../src/lib/storage.js");
const { withPhotoUrls } = await import("../src/modules/photos/photos.service.js");

beforeEach(() => {
  vi.clearAllMocks();
  storage.signedUrls.mockImplementation(async (bucket, paths) => new Map(paths.map((p) => [p, `https://storage.test/${bucket}/${p}`])));
});

describe("withPhotoUrls (decision 48)", () => {
  it("signs every distinct photo in ONE storage call; rows without a photo get null; photoPath is never returned", async () => {
    const rows = [
      { applicationId: "a1", photoPath: "p1/x.jpg" },
      { applicationId: "a2", photoPath: null },
      { applicationId: "a3", photoPath: "p1/x.jpg" },
      { applicationId: "a4", photoPath: "p2/y.png" },
    ];
    const result = await withPhotoUrls(rows);

    expect(storage.signedUrls).toHaveBeenCalledTimes(1);
    expect(storage.signedUrls).toHaveBeenCalledWith("photos", ["p1/x.jpg", "p2/y.png"]);
    expect(result).toEqual([
      { applicationId: "a1", photoUrl: "https://storage.test/photos/p1/x.jpg" },
      { applicationId: "a2", photoUrl: null },
      { applicationId: "a3", photoUrl: "https://storage.test/photos/p1/x.jpg" },
      { applicationId: "a4", photoUrl: "https://storage.test/photos/p2/y.png" },
    ]);
  });

  it("no photos (or no rows) → no storage call", async () => {
    expect(await withPhotoUrls([{ id: 1, photoPath: null }, { id: 2 }])).toEqual([
      { id: 1, photoUrl: null },
      { id: 2, photoUrl: null },
    ]);
    expect(await withPhotoUrls([])).toEqual([]);
    expect(storage.signedUrls).not.toHaveBeenCalled();
  });

  it("a storage failure never breaks the list: every photoUrl is null (initials shown)", async () => {
    storage.signedUrls.mockRejectedValue(new Error("storage down"));
    expect(await withPhotoUrls([{ id: 1, photoPath: "p1/x.jpg" }])).toEqual([{ id: 1, photoUrl: null }]);
  });

  it("a path storage could not sign → null", async () => {
    storage.signedUrls.mockResolvedValue(new Map());
    expect(await withPhotoUrls([{ id: 1, photoPath: "p1/gone.jpg" }])).toEqual([{ id: 1, photoUrl: null }]);
  });
});
