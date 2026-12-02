// Values use 0 for draws, odd remaining plies for wins, and even for losses.
export function readPrunedDistance(index, present, rank, distances) {
  if (!Number.isInteger(index) || index < 0 || index >= present.length * 32) return undefined;
  const word = index >>> 5;
  const bit = (1 << (index & 31)) >>> 0;
  if (!(present[word] & bit)) return undefined;

  const block = index >>> 9;
  let offset = rank[block];
  for (let i = block * 16; i < word; i++) offset += popcount(present[i]);
  return distances[offset + popcount(present[word] & (bit - 1))];
}

function popcount(value) {
  value -= (value >>> 1) & 0x55555555;
  value = (value & 0x33333333) + ((value >>> 2) & 0x33333333);
  return Math.imul((value + (value >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}
