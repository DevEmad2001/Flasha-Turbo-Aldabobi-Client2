/**
 * رفع مجلد dist/ إلى السيرفر عبر SFTP.
 * لا تضع كلمة المرور هنا — استخدم متغيرات البيئة فقط.
 *
 * مثال (PowerShell):
 *   $env:SFTP_PASSWORD = 'كلمة-المرور'
 *   npm run deploy:sftp
 *
 * اختياري:
 *   SFTP_HOST (افتراضي 194.163.157.119)
 *   SFTP_USER (افتراضي adminftp)
 *   SFTP_PORT (افتراضي 22)
 *   SFTP_REMOTE مجلد الوجهة على السيرفر (افتراضي public_html — غيّره إن كان مسارك مختلفاً)
 */
import SftpClient from "ssh2-sftp-client";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const dist = path.join(root, "dist");

const credPath = path.join(root, ".sftp-credentials.json");
if (fs.existsSync(credPath)) {
  try {
    const cred = JSON.parse(fs.readFileSync(credPath, "utf8"));
    if (cred.password && !process.env.SFTP_PASSWORD) process.env.SFTP_PASSWORD = String(cred.password);
    if (cred.remote && !process.env.SFTP_REMOTE) process.env.SFTP_REMOTE = String(cred.remote);
    if (cred.host && !process.env.SFTP_HOST) process.env.SFTP_HOST = String(cred.host);
    if (cred.user && !process.env.SFTP_USER) process.env.SFTP_USER = String(cred.user);
    if (cred.port != null && !process.env.SFTP_PORT) process.env.SFTP_PORT = String(cred.port);
  } catch {
    console.error("Invalid .sftp-credentials.json");
    process.exit(1);
  }
}

const host = process.env.SFTP_HOST || "194.163.157.119";
const port = Number(process.env.SFTP_PORT || 22);
const username = process.env.SFTP_USER || "adminftp";
const password = process.env.SFTP_PASSWORD || process.env.SFTP_PASS;
const remoteBase = (process.env.SFTP_REMOTE || "public_html").replace(/\\/g, "/").replace(/\/$/, "");

if (!password) {
  console.error("Missing SFTP_PASSWORD (or SFTP_PASS). Do not commit passwords to the repo.");
  process.exit(1);
}

if (!fs.existsSync(dist)) {
  console.error("dist/ not found. Run: npm run build");
  process.exit(1);
}

async function uploadDir(client, localDir, remoteDir) {
  await client.mkdir(remoteDir, true).catch(() => {});
  const entries = fs.readdirSync(localDir, { withFileTypes: true });
  for (const e of entries) {
    const localPath = path.join(localDir, e.name);
    const remotePath = `${remoteDir}/${e.name}`.replace(/\/+/g, "/");
    if (e.isDirectory()) {
      await uploadDir(client, localPath, remotePath);
    } else {
      await client.fastPut(localPath, remotePath);
      process.stdout.write(`.\n`);
    }
  }
}

const client = new SftpClient();
try {
  await client.connect({ host, port, username, password });
  console.log(`Connected to ${host}:${port} as ${username}`);
  console.log(`Uploading dist/ -> ${remoteBase || "."}/`);
  await uploadDir(client, dist, remoteBase || ".");
  console.log("Done.");
} catch (err) {
  console.error(err);
  process.exit(1);
} finally {
  client.end().catch(() => {});
}
