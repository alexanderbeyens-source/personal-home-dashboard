// Reads the strength sets from an original Garmin activity file, in memory only.
import { inflateRawSync } from "node:zlib";

const MAX_ENTRY_BYTES = 50 * 1024 * 1024;

// Minimal ZIP reader (stored and deflated entries), enough for Garmin's one-file downloads.
export function unzip(buffer) {
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error("Geen geldig ZIP-bestand.");
  const files = [];
  let offset = buffer.readUInt32LE(end + 16);
  for (let index = 0; index < buffer.readUInt16LE(end + 10); index += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error("Geen geldig ZIP-bestand.");
    const method = buffer.readUInt16LE(offset + 10);
    const size = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const local = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString("utf8", offset + 46, offset + 46 + nameLength);
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const packed = buffer.subarray(start, start + size);
    if (method !== 0 && method !== 8) throw new Error("ZIP-compressie wordt niet ondersteund.");
    files.push({ name, data: method === 0 ? packed : inflateRawSync(packed, { maxOutputLength: MAX_ENTRY_BYTES }) });
    offset += 46 + nameLength + buffer.readUInt16LE(offset + 30) + buffer.readUInt16LE(offset + 32);
  }
  return files;
}

// `types` is Profile.types of the FIT SDK. The exercise name depends on its category, for example
// category "benchPress" uses the list "benchPressExerciseName".
export function exerciseName(category, subtype, types) {
  const first = (value) => (Array.isArray(value) ? value[0] : value) ?? null;
  const group = first(category);
  const detail = first(subtype);
  if (group === null) return null;
  return types[`${group}ExerciseName`]?.[detail] ?? String(group);
}

export function mapSets(messages, types) {
  return (messages.setMesgs ?? []).map((set) => ({
    type: set.setType ?? null,
    exercise: exerciseName(set.category, set.categorySubtype, types),
    reps: set.repetitions ?? null,
    kg: set.weight ?? null,
    seconds: set.duration ?? null,
  }));
}

export function readFitSets(zip, { Decoder, Stream, Profile }) {
  const file = unzip(zip).find((entry) => Decoder.isFIT(Stream.fromBuffer(entry.data)));
  if (!file) return null;
  const { messages, errors } = new Decoder(Stream.fromBuffer(file.data)).read();
  return { sets: mapSets(messages, Profile.types), damaged: errors.length > 0 };
}
