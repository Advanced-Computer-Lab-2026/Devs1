const crypto = require("node:crypto");

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const config = () => {
  const clientId = process.env.GOOGLE_CALENDAR_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CALENDAR_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_CALENDAR_REDIRECT_URI;
  const encryptionKey = Buffer.from(process.env.CALENDAR_TOKEN_ENCRYPTION_KEY || "", "base64");
  const clientOrigin = process.env.CLIENT_ORIGIN || "http://localhost:5173";
  const validUrl = (value) => {
    try {
      const url = new URL(value);
      return !url.username && !url.password && !url.hash &&
        (url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)));
    } catch { return false; }
  };
  if (!clientId || !clientSecret || encryptionKey.length !== 32 || !validUrl(redirectUri) || !validUrl(clientOrigin)) {
    throw httpError(503, "Google Calendar is not configured. Please contact administration.");
  }
  return { clientId, clientSecret, redirectUri, encryptionKey, clientOrigin: new URL(clientOrigin).origin };
};
const configured = () => { try { config(); return true; } catch { return false; } };
const hash = (value) => crypto.createHash("sha256").update(value).digest("hex");
const secret = () => crypto.randomBytes(32).toString("hex");
const encrypt = (value, userId) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", config().encryptionKey, iv);
  cipher.setAAD(Buffer.from(String(userId)));
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return `v1:${iv.toString("base64")}:${cipher.getAuthTag().toString("base64")}:${data.toString("base64")}`;
};
const decrypt = (value, userId) => {
  try {
    const [version, iv, tag, data, extra] = String(value).split(":");
    if (version !== "v1" || extra !== undefined) throw new Error("Invalid ciphertext");
    const decipher = crypto.createDecipheriv("aes-256-gcm", config().encryptionKey, Buffer.from(iv, "base64"));
    decipher.setAAD(Buffer.from(String(userId)));
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
  } catch { throw httpError(409, "Your calendar authorization is unavailable. Please reconnect Google Calendar."); }
};

module.exports = { httpError, config, configured, hash, secret, encrypt, decrypt };
