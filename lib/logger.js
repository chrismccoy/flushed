function encode(line) {
  try {
    return JSON.stringify(line);
  } catch {
    const seen = new WeakSet();
    return JSON.stringify(line, (key, value) => {
      if (typeof value === 'bigint') return String(value);
      if (value === null || typeof value !== 'object') return value;
      if (seen.has(value)) return '[Circular]';
      seen.add(value);
      return value;
    });
  }
}

function write(stream, level, message, fields) {
  const line = { ...fields, time: new Date().toISOString(), level, message };
  stream.write(`${encode(line)}\n`);
}

export function createLogger({ out = process.stdout, err = process.stderr } = {}) {
  return {
    info: (message, fields) => write(out, 'info', message, fields),
    warn: (message, fields) => write(err, 'warn', message, fields),
    error: (message, fields) => write(err, 'error', message, fields),
  };
}
