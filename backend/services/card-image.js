function matchesCardImage(buffer, type) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return false;
  if (type === 'image/jpeg') return buffer.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
  if (type === 'image/png') return buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
  return type === 'image/webp' && buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP';
}

module.exports = { matchesCardImage };
