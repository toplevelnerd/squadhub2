import { z } from 'zod';

const inlineRaster = z.string().max(65536)
  .regex(/^data:image\/(?:png|webp);base64,[A-Za-z0-9+/]+={0,2}$/);

export function imageReference(maxUrlLength: number) {
  return z.union([z.url().max(maxUrlLength), inlineRaster]).nullable();
}

export const teamPhotoData = z.string().max(524288)
  .regex(/^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/).nullable();
