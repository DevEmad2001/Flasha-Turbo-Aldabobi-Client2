export const MAX_IMAGE_UPLOAD_MB = 10;

export const uploadTooLargeMessage =
  `حجم الصورة كبير جداً. الحد الأقصى ${MAX_IMAGE_UPLOAD_MB}MB. Image is too large. Maximum size is ${MAX_IMAGE_UPLOAD_MB}MB.`;

export async function throwReadableUploadError(response: Response, fallback: string): Promise<never> {
  if (response.status === 413) {
    throw new Error(uploadTooLargeMessage);
  }

  const errorData = await response.json().catch(() => ({} as { error?: string }));
  throw new Error(errorData.error || fallback);
}
