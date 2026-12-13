const SALT = "RILAPTRA_EXT_SALT_2026";
const CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

function randomSegment(length = 8): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => CHARS[b % CHARS.length]).join("");
}

async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function generateKey(): Promise<string> {
  while (true) {
    const key = `RILAPTRA-${randomSegment()}-${randomSegment()}`;
    const hash = await sha256Hex(key + SALT);
    if (hash.startsWith("00")) {
      return key;
    }
  }
}

const count = Math.max(1, parseInt(Bun.argv[2] || "1", 10) || 1);
for (let i = 0; i < count; i++) {
  console.log(await generateKey());
}
