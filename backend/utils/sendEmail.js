import nodemailer from "nodemailer";

let transporter = null;

const getTransporter = () => {
  if (transporter) {
    return transporter;
  }

  const {
    SMTP_HOST,
    SMTP_PORT,
    SMTP_USER,
    SMTP_PASS,
  } = process.env;

  if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASS) {
    throw new Error(
      "SMTP configuration missing hai. Backend .env file check karo."
    );
  }

  const port = Number(SMTP_PORT);

  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS,
    },
  });

  return transporter;
};

const sendEmail = async ({
  to,
  subject,
  text,
  html,
}) => {
  if (!to || !subject) {
    throw new Error("Email recipient aur subject required hain.");
  }

  const emailTransporter = getTransporter();

  const info = await emailTransporter.sendMail({
    from:
      process.env.EMAIL_FROM ||
      `Rakshak India <${process.env.SMTP_USER}>`,
    to,
    subject,
    text,
    html,
  });

  return info;
};

export default sendEmail;