import mongoose from "mongoose";

const otpSchema = new mongoose.Schema(
  {
    identifier: {
      type: String,
      required: [true, "Email or phone number is required"],
      trim: true,
    },

    channel: {
      type: String,
      required: true,
      enum: ["email", "phone"],
    },

    purpose: {
      type: String,
      required: true,
      enum: ["register", "forgot-password"],
    },

    otpHash: {
      type: String,
      required: true,
      select: false,
    },

    attempts: {
      type: Number,
      default: 0,
      min: 0,
      max: 5,
    },

    verified: {
      type: Boolean,
      default: false,
    },

    expiresAt: {
      type: Date,
      required: true,
    },

    resendAvailableAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

/*
  OTP expiry hone ke baad MongoDB document
  automatically delete kar dega.
*/
otpSchema.index(
  {
    expiresAt: 1,
  },
  {
    expireAfterSeconds: 0,
  }
);

otpSchema.index({
  identifier: 1,
  channel: 1,
  purpose: 1,
});

otpSchema.methods.isExpired = function () {
  return new Date() > this.expiresAt;
};

otpSchema.methods.canResend = function () {
  return new Date() >= this.resendAvailableAt;
};

const Otp = mongoose.model("Otp", otpSchema);

export default Otp;