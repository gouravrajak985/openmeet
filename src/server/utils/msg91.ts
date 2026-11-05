import { config } from "./config";
import { logger } from "./logger";

const MSG91_BASE = "https://control.msg91.com/api/v5";

/**
 * Checks if MSG91 is properly configured.
 */
export function isMsg91Configured(): boolean {
  return Boolean(config.MSG91_AUTH_KEY && config.MSG91_TEMPLATE_ID);
}

/** Phone number safe for logs: only the last 2 digits are kept. */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.length > 2 ? `${"*".repeat(digits.length - 2)}${digits.slice(-2)}` : "**";
}

/**
 * Normalizes a phone number to 10 digits.
 * Strips +91, leading 0, spaces, and non-digit characters.
 */
export function normalizePhone(phone: string): string {
  let normalized = phone.replace(/\D/g, "");
  if (normalized.startsWith("91") && normalized.length === 12) {
    normalized = normalized.slice(2);
  }
  if (normalized.startsWith("0") && normalized.length === 11) {
    normalized = normalized.slice(1);
  }
  return normalized;
}

/**
 * Validates that a phone number is exactly 10 digits.
 */
export function isValidIndianPhone(phone: string): boolean {
  const normalized = normalizePhone(phone);
  return /^[6-9]\d{9}$/.test(normalized);
}

/**
 * Sends an OTP to the given phone number via MSG91.
 * Phone should be 10-digit Indian number.
 */
export async function sendOtp(phone: string): Promise<{ success: boolean; error?: string }> {
  if (!isMsg91Configured()) {
    logger.error("MSG91 not configured");
    return { success: false, error: "OTP service not configured" };
  }

  const normalized = normalizePhone(phone);
  if (!isValidIndianPhone(normalized)) {
    return { success: false, error: "Invalid phone number" };
  }

  const mobile = `91${normalized}`;

  try {
    const url = new URL(`${MSG91_BASE}/otp`);
    url.searchParams.set("template_id", config.MSG91_TEMPLATE_ID!);
    url.searchParams.set("mobile", mobile);
    url.searchParams.set("otp_expiry", String(config.OTP_EXPIRY_MINUTES));
    url.searchParams.set("otp_length", "4");

    const res = await fetch(url.toString(), {
      method: "POST",
      headers: {
        authkey: config.MSG91_AUTH_KEY!,
        "Content-Type": "application/json",
      },
    });

    const data = (await res.json().catch(() => ({}))) as { type?: string; message?: string };

    if (!res.ok || data.type === "error") {
      logger.error("MSG91 sendOtp failed", { status: res.status, type: data.type });
      return { success: false, error: data.message || "Failed to send OTP" };
    }

    logger.info("OTP sent successfully", { phone: maskPhone(normalized) });
    return { success: true };
  } catch (error) {
    logger.error("MSG91 sendOtp exception", error);
    return { success: false, error: "Failed to send OTP" };
  }
}

/**
 * Verifies an OTP for the given phone number via MSG91.
 * Phone should be 10-digit Indian number.
 */
export async function verifyOtp(
  phone: string,
  otp: string,
): Promise<{ success: boolean; error?: string }> {
  if (!isMsg91Configured()) {
    logger.error("MSG91 not configured");
    return { success: false, error: "OTP service not configured" };
  }

  const normalized = normalizePhone(phone);
  if (!isValidIndianPhone(normalized)) {
    return { success: false, error: "Invalid phone number" };
  }

  const mobile = `91${normalized}`;

  try {
    const url = new URL(`${MSG91_BASE}/otp/verify`);
    url.searchParams.set("mobile", mobile);
    url.searchParams.set("otp", otp);

    const res = await fetch(url.toString(), {
      method: "GET",
      headers: { authkey: config.MSG91_AUTH_KEY! },
    });

    const data = (await res.json().catch(() => ({}))) as { type?: string; message?: string };

    if (res.ok && data.type === "success") {
      logger.info("OTP verified successfully", { phone: maskPhone(normalized) });
      return { success: true };
    }

    logger.warn("OTP verification failed", { phone: maskPhone(normalized), type: data.type });
    return { success: false, error: data.message || "Invalid OTP" };
  } catch (error) {
    logger.error("MSG91 verifyOtp exception", error);
    return { success: false, error: "Failed to verify OTP" };
  }
}
