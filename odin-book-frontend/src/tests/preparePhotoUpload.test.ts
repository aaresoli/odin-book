import { afterEach, expect, it, vi } from "vitest";
import { preparePhotoUpload } from "../shared/api/preparePhotoUpload";

const original = new File([new Uint8Array(1024 * 1024)], "photo.jpg", {
  type: "image/jpeg",
  lastModified: 1234,
});

function mockEncoder(encodedBytes: number) {
  const close = vi.fn();
  vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 3000, height: 4000, close }));
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage,
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => {
    callback(new Blob([new Uint8Array(encodedBytes)], { type: "image/jpeg" }));
  });
  return { drawImage, close };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  ["avatar", 768, 1024],
  ["banner", 1536, 2048],
  ["post", 1920, 2560],
] as const)("shrinks an oriented JPEG for %s while retaining its aspect ratio", async (purpose, width, height) => {
  const { drawImage, close } = mockEncoder(128 * 1024);

  const upload = await preparePhotoUpload(original, purpose);

  expect(createImageBitmap).toHaveBeenCalledWith(original, { imageOrientation: "from-image" });
  expect(drawImage).toHaveBeenCalledWith(expect.objectContaining({ width: 3000, height: 4000 }), 0, 0, width, height);
  expect(close).toHaveBeenCalledOnce();
  expect(upload).toMatchObject({ name: original.name, type: original.type, lastModified: 1234, size: 128 * 1024 });
});

it("keeps untouched files and JPEGs with marginal savings", async () => {
  mockEncoder(1000 * 1024);
  const small = new File(["photo"], "small.jpg", { type: "image/jpeg" });
  const gif = new File([original], "animated.gif", { type: "image/gif" });

  expect(await preparePhotoUpload(small, "post")).toBe(small);
  expect(await preparePhotoUpload(gif, "post")).toBe(gif);
  expect(createImageBitmap).not.toHaveBeenCalled();
  expect(await preparePhotoUpload(original, "post")).toBe(original);
});

it("falls back to the original file if decoding fails", async () => {
  vi.stubGlobal("createImageBitmap", vi.fn().mockRejectedValue(new Error("decode failed")));
  expect(await preparePhotoUpload(original, "post")).toBe(original);
});
