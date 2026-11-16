import zlib from 'zlib';

/**
 * Storage Optimization & Compression Utility
 *
 * Architectural Principles:
 * 1. Selective Application: Normal operational columns (customer_id, status, amount, dates)
 *    are NEVER compressed. They remain strongly typed to support high-performance B-tree indexes,
 *    foreign key checks, and range filters.
 * 2. PostgreSQL TOAST: For JSONB and TEXT columns, PostgreSQL automatically applies TOAST
 *    (The Oversized-Attribute Storage Technique) using LZ4 or pglz compression whenever
 *    a row's attribute exceeds 2 KB. This happens transparently with zero developer friction.
 * 3. Application-Level Compression: Used specifically for large diagnostic audit snapshots,
 *    payload diffs, or system state backups exceeding 1 KB before persisting into BYTEA.
 */

const COMPRESSION_THRESHOLD_BYTES = 1024; // 1 KB threshold

/**
 * Compresses large serialized objects or strings into a binary buffer using zlib deflate.
 * Skips compression if payload is smaller than threshold.
 */
export function compressPayload(data) {
  if (data === null || data === undefined) return null;

  const rawString = typeof data === 'string' ? data : JSON.stringify(data);
  const rawBuffer = Buffer.from(rawString, 'utf-8');

  if (rawBuffer.length < COMPRESSION_THRESHOLD_BYTES) {
    return {
      isCompressed: false,
      buffer: rawBuffer,
      originalSize: rawBuffer.length,
      storedSize: rawBuffer.length,
    };
  }

  const compressed = zlib.deflateRawSync(rawBuffer, { level: 6 });
  return {
    isCompressed: true,
    buffer: compressed,
    originalSize: rawBuffer.length,
    storedSize: compressed.length,
    ratio: Math.round(((rawBuffer.length - compressed.length) / rawBuffer.length) * 100),
  };
}

/**
 * Decompresses binary payload buffer back to an object or string.
 */
export function decompressPayload(buffer, isCompressed = true) {
  if (!buffer) return null;
  try {
    const rawBuffer = isCompressed ? zlib.inflateRawSync(buffer) : buffer;
    const str = rawBuffer.toString('utf-8');
    try {
      return JSON.parse(str);
    } catch {
      return str;
    }
  } catch (err) {
    console.error('[Compression] Decompression error:', err.message);
    return null;
  }
}

/**
 * Benchmarks compression ratio and CPU overhead for a given payload.
 */
export function benchmarkCompression(sampleData) {
  const jsonStr = typeof sampleData === 'string' ? sampleData : JSON.stringify(sampleData);
  const rawBytes = Buffer.byteLength(jsonStr, 'utf-8');

  // 1. Measure deflate
  const startDeflate = process.hrtime.bigint();
  const deflated = zlib.deflateRawSync(Buffer.from(jsonStr), { level: 6 });
  const endDeflate = process.hrtime.bigint();
  const deflateTimeUs = Number(endDeflate - startDeflate) / 1000;

  // 2. Measure gzip
  const startGzip = process.hrtime.bigint();
  const gzipped = zlib.gzipSync(Buffer.from(jsonStr), { level: 6 });
  const endGzip = process.hrtime.bigint();
  const gzipTimeUs = Number(endGzip - startGzip) / 1000;

  return {
    originalSizeBytes: rawBytes,
    deflate: {
      compressedSizeBytes: deflated.length,
      savingsPercent: Math.round(((rawBytes - deflated.length) / rawBytes) * 100),
      durationUs: Math.round(deflateTimeUs),
    },
    gzip: {
      compressedSizeBytes: gzipped.length,
      savingsPercent: Math.round(((rawBytes - gzipped.length) / rawBytes) * 100),
      durationUs: Math.round(gzipTimeUs),
    },
    toastComparison: {
      toastStrategy: 'Native PostgreSQL TOAST automatically handles columns > 2KB using LZ4/pglz with zero application latency.',
      recommendation: rawBytes < 1024 ? 'Store uncompressed in normal JSONB' : 'Beneficial for compression',
    },
  };
}

