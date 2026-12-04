const ID_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
const GENERATED_ID_LENGTH = 16;
const BASE = ID_CHARS.length;
const COUNTER_WIDTH = 2;
const COUNTER_MODULUS = BASE ** COUNTER_WIDTH;

let fallbackCounter = 0;

type RandomValuesSource = {
  getRandomValues(array: Uint8Array): Uint8Array;
};

function cryptoSource(): RandomValuesSource | null {
  const candidate = (globalThis as { crypto?: Partial<RandomValuesSource> }).crypto;
  return typeof candidate?.getRandomValues === "function"
    ? (candidate as RandomValuesSource)
    : null;
}

function encodeBase64UrlBytes(bytes: Uint8Array): string {
  let output = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index] ?? 0;
    const second = bytes[index + 1] ?? 0;
    const third = bytes[index + 2] ?? 0;
    const value = (first << 16) | (second << 8) | third;
    output +=
      ID_CHARS.charAt((value >> 18) & 63) +
      ID_CHARS.charAt((value >> 12) & 63) +
      ID_CHARS.charAt((value >> 6) & 63) +
      ID_CHARS.charAt(value & 63);
  }
  return output;
}

function encodeFixedWidth(value: number, width: number): string {
  let remaining = value;
  let output = "";
  for (let position = 0; position < width; position += 1) {
    output = ID_CHARS.charAt(remaining % BASE) + output;
    remaining = Math.floor(remaining / BASE);
  }
  return output;
}

function randomChar(): string {
  return ID_CHARS.charAt(Math.floor(Math.random() * BASE) % BASE);
}

// Zepp runtimes are not guaranteed to expose WebCrypto. The fallback is not a
// secret-quality RNG, but it is not random-only either: millisecond time plus a
// process-local counter prevents collisions between rapid successive IDs, with
// Math.random adding entropy across restarts and runtimes.
function generateFallbackId(): string {
  fallbackCounter = (fallbackCounter + 1) % COUNTER_MODULUS;
  let randomSuffix = "";
  for (let index = 0; index < GENERATED_ID_LENGTH - 8 - COUNTER_WIDTH; index += 1) {
    randomSuffix += randomChar();
  }
  return (
    encodeFixedWidth(Date.now(), 8) +
    encodeFixedWidth(fallbackCounter, COUNTER_WIDTH) +
    randomSuffix
  );
}

export function generateRequestId(): string {
  const crypto = cryptoSource();
  if (crypto) {
    const bytes = new Uint8Array(12);
    return encodeBase64UrlBytes(crypto.getRandomValues(bytes));
  }
  return generateFallbackId();
}
