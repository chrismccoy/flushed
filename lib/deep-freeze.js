export function deepFreeze(value, seen = new WeakSet()) {
  seen.add(value);
  for (const key of Object.keys(value)) {
    const child = value[key];
    if (child && typeof child === 'object' && !ArrayBuffer.isView(child) && !seen.has(child)) deepFreeze(child, seen);
  }
  return Object.freeze(value);
}
