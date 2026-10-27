export const BYTES_PER_MB = 1024 * 1024;

export const toMb = (bytes) => Math.round(bytes / BYTES_PER_MB);
