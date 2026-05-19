import type { NextFunction, Request, Response } from "express";
import { AppError } from "../lib/AppError.js";

const MAX_FILE_SIZE = 3 * 1024 * 1024;

const checkFileSize = (file: Express.Multer.File | undefined): void => {
  if (file && file.size > MAX_FILE_SIZE) {
    throw AppError.badRequest(`File ${file.fieldname} exceeds the 3 MB limit`);
  }
};

export const fileSizeLimit = (req: Request, _res: Response, next: NextFunction): void => {
  if (req.file) {
    checkFileSize(req.file);
  }

  if (req.files) {
    if (Array.isArray(req.files)) {
      req.files.forEach(checkFileSize);
    } else {
      Object.values(req.files).forEach((files) => {
        (files as Express.Multer.File[]).forEach(checkFileSize);
      });
    }
  }

  next();
};

export default fileSizeLimit;
