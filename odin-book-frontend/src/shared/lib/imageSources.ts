const CLOUDINARY_IMAGE = /^(https:\/\/res\.cloudinary\.com\/[^/?#\s]+\/image\/upload\/)([^?#\s]+)$/;
const CLOUDINARY_TRANSFORM_OR_SIGNATURE = /^(?:[a-z]{1,3}_[^/]*|s--[^/]+--)\//;
const UNSPLASH_PHOTO = /^https:\/\/images\.unsplash\.com\/photo-[\w-]+\?[^#]+$/;
const UNSPLASH_SEED_PARAMETERS = new Set(["w", "h", "fit", "auto", "q"]);

interface ImageVariant {
  originalWidth?: number;
  atWidth: (width: number) => string;
}

const variantFor = (url: string): ImageVariant | undefined => {
  const cloudinary = CLOUDINARY_IMAGE.exec(url);
  if (cloudinary && !CLOUDINARY_TRANSFORM_OR_SIGNATURE.test(cloudinary[2])) {
    return { atWidth: (width) => `${cloudinary[1]}f_auto,q_auto,c_limit,w_${width}/${cloudinary[2]}` };
  }
  if (!UNSPLASH_PHOTO.test(url)) return undefined;

  // Existing seed URLs already specify a crop. Scale both dimensions to keep that crop,
  // and leave URLs using other CDN features (such as signatures or pixel ratios) intact.
  const parsed = new URL(url);
  const params = parsed.searchParams;
  if (params.get("fit") !== "crop" || [...params.keys()].some((key) => !UNSPLASH_SEED_PARAMETERS.has(key))) {
    return undefined;
  }
  const originalWidth = Number(params.get("w"));
  const originalHeight = Number(params.get("h"));
  if (!Number.isSafeInteger(originalWidth) || originalWidth < 1) return undefined;
  if (!Number.isSafeInteger(originalHeight) || originalHeight < 1) return undefined;

  return {
    originalWidth,
    atWidth: (width) => {
      if (width === originalWidth) return url;
      params.set("w", String(width));
      params.set("h", String(Math.max(1, Math.round((width / originalWidth) * originalHeight))));
      return parsed.href;
    },
  };
};

export const imageSources = (
  url: string,
  widths: readonly number[],
  sizes: string,
): { src: string; srcSet?: string; sizes?: string } => {
  const variant = variantFor(url);
  if (!variant || widths.length === 0) return { src: url };

  const candidates = new Set(widths.map((width) => Math.min(width, variant.originalWidth ?? width)));
  const srcSet = [...candidates].map((width) => `${variant.atWidth(width)} ${width}w`).join(", ");
  return { sizes, srcSet, src: variant.atWidth(Math.max(...candidates)) };
};

// Use the same variants across the feed, account controls and people lists so browsers can reuse them.
export const avatarSources = (url: string, size: number) =>
  imageSources(url, size <= 48 ? [48, 96] : [64, 128], `${size}px`);

export const profileAvatarWidths = [96, 128, 192, 256, 384];
export const profileBannerWidths = [400, 640, 800, 1200];
