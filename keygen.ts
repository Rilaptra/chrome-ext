const LICENSE_SALT = "RILAPTRA_EXT_SALT_2026";

function simpleCryptHash(input: string): string {
  let h1 = 5381;
  let h2 = 1777;
  for (let i = 0; i < input.length; i++) {
    const cVal = input.charCodeAt(i);
    h1 = ((h1 * 33) ^ cVal) & 0x7fffffff;
    h2 = ((h2 * 37) ^ (cVal * 11)) & 0x7fffffff;
  }
  return (h1.toString(16) + h2.toString(16)).toUpperCase().slice(0, 8);
}

let hwid = (Bun.argv[2] || "").trim().toUpperCase();
if (!hwid) {
  hwid = (prompt("Enter 6-char HWID:") || "").trim().toUpperCase();
}

if (!/^[A-F0-9]{6}$/.test(hwid)) {
  console.error("Error: HWID must be a 6-character uppercase hex string (e.g. A1B2C3).");
  process.exit(1);
}

const hash = simpleCryptHash(hwid + LICENSE_SALT);
console.log(`ERZ-${hwid}-${hash}-PRO`);
