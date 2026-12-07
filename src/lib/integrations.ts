import { activeProvider, razorpayConfigured } from "./payments/gateway";

export function cloudinaryConfigured() {
  return !!(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET);
}

export function integrationStatus() {
  const keyId = process.env.RAZORPAY_KEY_ID ?? "";
  return {
    payments: {
      activeProvider: activeProvider(),
      razorpayConfigured: razorpayConfigured(),
      razorpayMode: keyId.startsWith("rzp_live_") ? "LIVE" : keyId.startsWith("rzp_test_") ? "TEST" : null,
      webhookSecretSet: !!process.env.RAZORPAY_WEBHOOK_SECRET,
      autoCapture: process.env.RAZORPAY_AUTO_CAPTURE !== "false",
    },
    cloudinary: cloudinaryConfigured(),
    fcm: !!process.env.FCM_SERVER_KEY,
  };
}
