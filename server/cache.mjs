/**
 * Bounded Map cache helper with FIFO/LRU-on-write eviction to prevent unbounded heap growth.
 */
export function setBoundedMap(map, key, value, maxSize) {
  if (map.has(key)) {
    map.delete(key);
  }
  while (map.size >= maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
  map.set(key, value);
}
