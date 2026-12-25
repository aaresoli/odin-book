-- Media alt text and intrinsic dimensions (D14).
ALTER TABLE "Media"
  ADD COLUMN "alt" TEXT,
  ADD COLUMN "width" INTEGER,
  ADD COLUMN "height" INTEGER;
