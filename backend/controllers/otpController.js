import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

import User from "../models/User.js";
import Otp from "../models/Otp.js";
import generateOtp from "../utils/generateOtp.js";
import sendEmail from "../utils/sendEmail.js";

const OTP_EXPIRY_MINUTES = 5;
const OTP_RESEND_SECONDS = 60;
const MAX_OTP_ATTEMPTS = 5;

const allowedPurposes = ["register", "forgot-password"];

const normalizeEmail = (email) => {
  return String(email || "").trim().toLowerCase();
};

const createVerificationToken = ({ email, purpose }) => {
  const secret = process.env.OTP_TOKEN_SECRET || process.env.JWT_SECRET;

  if (!secret) {
    throw new Error("OTP token secret missing hai.");
  }

  return jwt.sign(
    {
      email,
      purpose,
      type: "email-otp-verification",
    },
    secret,
    {
      expiresIn: "10m",
    }
  );
};

const createOtpEmailHtml = ({ otp, purpose }) => {
  const heading =
    purpose === "forgot-password"
      ? "Reset your Rakshak password"
      : "Verify your Rakshak account";

  return `
    <div style="
      max-width: 560px;
      margin: 0 auto;
      padding: 32px;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      background: #ffffff;
      font-family: Arial, sans-serif;
      color: #0f172a;
    ">
      <h1 style="margin: 0; font-size: 26px;">
        Rakshak India
      </h1>

      <h2 style="margin-top: 24px; font-size: 20px;">
        ${heading}
      </h2>

      <p style="color: #475569; line-height: 1.7;">
        Aapka verification OTP niche diya gaya hai:
      </p>

      <div style="
        margin: 24px 0;
        padding: 18px;
        border-radius: 12px;
        background: #eff6ff;
        color: #2563eb;
        text-align: center;
        font-size: 32px;
        font-weight: 700;
        letter-spacing: 8px;
      ">
        ${otp}
      </div>

      <p style="color: #475569; line-height: 1.7;">
        Ye OTP ${OTP_EXPIRY_MINUTES} minutes tak valid hai.
        Is OTP ko kisi ke saath share mat karna.
      </p>

      <p style="margin-top: 28px; color: #94a3b8; font-size: 13px;">
        Agar aapne ye request nahi ki, to is email ko ignore kar sakte hain.
      </p>
    </div>
  `;
};

export const sendEmailOtp = async (req, res) => {
  try {
    const { email, purpose = "register" } = req.body;

    const cleanEmail = normalizeEmail(email);

    if (!cleanEmail) {
      return res.status(400).json({
        success: false,
        message: "Email address is required.",
      });
    }

    if (!allowedPurposes.includes(purpose)) {
      return res.status(400).json({
        success: false,
        message: "Invalid OTP purpose.",
      });
    }

    const existingUser = await User.findOne({
      email: cleanEmail,
    });

    if (purpose === "register" && existingUser) {
      return res.status(409).json({
        success: false,
        message: "Email already registered hai.",
      });
    }

    if (purpose === "forgot-password" && !existingUser) {
      return res.status(404).json({
        success: false,
        message: "Is email se koi account registered nahi hai.",
      });
    }

    const existingOtp = await Otp.findOne({
      identifier: cleanEmail,
      channel: "email",
      purpose,
      verified: false,
    }).sort({
      createdAt: -1,
    });

    if (
      existingOtp &&
      existingOtp.resendAvailableAt &&
      new Date() < existingOtp.resendAvailableAt
    ) {
      const remainingSeconds = Math.ceil(
        (existingOtp.resendAvailableAt.getTime() - Date.now()) / 1000
      );

      return res.status(429).json({
        success: false,
        message: `Please ${remainingSeconds} seconds baad OTP resend karo.`,
      });
    }

    await Otp.deleteMany({
      identifier: cleanEmail,
      channel: "email",
      purpose,
    });

    const otp = generateOtp();
    const otpHash = await bcrypt.hash(otp, 10);

    const expiresAt = new Date(
      Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000
    );

    const resendAvailableAt = new Date(
      Date.now() + OTP_RESEND_SECONDS * 1000
    );

    const otpRecord = await Otp.create({
      identifier: cleanEmail,
      channel: "email",
      purpose,
      otpHash,
      attempts: 0,
      verified: false,
      expiresAt,
      resendAvailableAt,
    });

    try {
      await sendEmail({
        to: cleanEmail,
        subject:
          purpose === "forgot-password"
            ? "Rakshak India Password Reset OTP"
            : "Rakshak India Email Verification OTP",
        text: `Your Rakshak India OTP is ${otp}. It is valid for ${OTP_EXPIRY_MINUTES} minutes.`,
        html: createOtpEmailHtml({
          otp,
          purpose,
        }),
      });
    } catch (emailError) {
      await Otp.findByIdAndDelete(otpRecord._id);

      console.error("OTP email sending error:", emailError);

      return res.status(500).json({
        success: false,
        message:
          "OTP email send nahi hui. SMTP configuration check karo.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "OTP successfully email par bhej diya gaya hai.",
      expiresIn: OTP_EXPIRY_MINUTES * 60,
      resendAfter: OTP_RESEND_SECONDS,
    });
  } catch (error) {
    console.error("Send email OTP error:", error);

    return res.status(500).json({
      success: false,
      message: "OTP send karte waqt server error aa gaya.",
    });
  }
};

export const verifyEmailOtp = async (req, res) => {
  try {
    const { email, otp, purpose = "register" } = req.body;

    const cleanEmail = normalizeEmail(email);
    const cleanOtp = String(otp || "").replace(/\D/g, "");

    if (!cleanEmail || !cleanOtp) {
      return res.status(400).json({
        success: false,
        message: "Email aur OTP required hain.",
      });
    }

    if (!/^\d{6}$/.test(cleanOtp)) {
      return res.status(400).json({
        success: false,
        message: "Please valid 6-digit OTP enter karo.",
      });
    }

    if (!allowedPurposes.includes(purpose)) {
      return res.status(400).json({
        success: false,
        message: "Invalid OTP purpose.",
      });
    }

    const otpRecord = await Otp.findOne({
      identifier: cleanEmail,
      channel: "email",
      purpose,
      verified: false,
    })
      .sort({
        createdAt: -1,
      })
      .select("+otpHash");

    if (!otpRecord) {
      return res.status(400).json({
        success: false,
        message: "OTP invalid hai ya expire ho chuka hai.",
      });
    }

    if (otpRecord.isExpired()) {
      await Otp.findByIdAndDelete(otpRecord._id);

      return res.status(400).json({
        success: false,
        message: "OTP expire ho chuka hai. Naya OTP request karo.",
      });
    }

    if (otpRecord.attempts >= MAX_OTP_ATTEMPTS) {
      await Otp.findByIdAndDelete(otpRecord._id);

      return res.status(429).json({
        success: false,
        message: "Bahut zyada incorrect attempts. Naya OTP request karo.",
      });
    }

    const otpMatches = await bcrypt.compare(
      cleanOtp,
      otpRecord.otpHash
    );

    if (!otpMatches) {
      otpRecord.attempts += 1;
      await otpRecord.save();

      const attemptsLeft =
        MAX_OTP_ATTEMPTS - otpRecord.attempts;

      return res.status(400).json({
        success: false,
        message: `Incorrect OTP. ${attemptsLeft} attempts remaining.`,
      });
    }

    otpRecord.verified = true;
    await otpRecord.save();

    const verificationToken = createVerificationToken({
      email: cleanEmail,
      purpose,
    });

    return res.status(200).json({
      success: true,
      message: "Email OTP successfully verify ho gaya.",
      verificationToken,
      purpose,
    });
  } catch (error) {
    console.error("Verify email OTP error:", error);

    return res.status(500).json({
      success: false,
      message: "OTP verify karte waqt server error aa gaya.",
    });
  }
};