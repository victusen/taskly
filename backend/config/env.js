import dotenv from 'dotenv';
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

dotenv.config({ path: resolve(fileURLToPath(new URL("..", import.meta.url)), ".env") });

export const ENV = {
  PORT: process.env.PORT || 3000,
  SUPABASE_URL: process.env.SUPABASE_URL || '',
  SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY || '',
  FRONTEND_URL: process.env.FRONTEND_URL || '',
  VERIFICATION_CODE_IV: process.env.VERIFICATION_CODE_IV || '',
  VERIFICATION_CODE_AUTHTAG: process.env.VERIFICATION_CODE_AUTHTAG || '',
  VERIFICATION_CODE_CIPHERTEXT: process.env.VERIFICATION_CODE_CIPHERTEXT || '',
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || '',
  R2_ACCOUNT_ID: process.env.R2_ACCOUNT_ID || '',
  R2_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID || '',
  R2_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY || '',
  R2_BUCKET_NAME: process.env.R2_BUCKET_NAME || '',
  R2_PUBLIC_BASE_URL: process.env.R2_PUBLIC_BASE_URL || '',
};
