import { v2 as cloudinary } from 'cloudinary';
import streamifier from 'streamifier';
import dotenv from 'dotenv';
dotenv.config();

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

export const uploadToCloudinary = (fileBuffer, folder = 'catalogues') => {
  return new Promise((resolve, reject) => {
    const cld_upload_stream = cloudinary.uploader.upload_stream(
      { folder, resource_type: 'auto' },
      (error, result) => {
        if (error) return reject(error);
        resolve(result);
      }
    );
    streamifier.createReadStream(fileBuffer).pipe(cld_upload_stream);
  });
};

export const extractPublicId = (url) => {
  if (!url || typeof url !== 'string') return null;
  if (!url.startsWith('http')) return url;
  const regex = /\/upload\/(?:v\d+\/)?(.+?)(?:\.[^.]+)?$/;
  const match = url.match(regex);
  return match ? match[1] : null;
};

export const deleteFromCloudinary = async (urlOrPublicId) => {
  try {
    const publicId = extractPublicId(urlOrPublicId);
    if (!publicId) return null;

    let res = await cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
    if (res?.result !== 'ok') {
      res = await cloudinary.uploader.destroy(publicId, { resource_type: 'raw' });
    }
    return res;
  } catch (err) {
    console.error('[Cloudinary Delete Error]', err.message);
    return null;
  }
};

export default cloudinary;
