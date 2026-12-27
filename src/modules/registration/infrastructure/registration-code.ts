import { randomInt } from "node:crypto";
import {
  REGISTRATION_CODE_ALPHABET,
  REGISTRATION_CODE_SEGMENT_LENGTH,
} from "../domain/registration";

function generateCodeSegment(): string {
  let segment = "";
  for (let i = 0; i < REGISTRATION_CODE_SEGMENT_LENGTH; i += 1) {
    const index = randomInt(0, REGISTRATION_CODE_ALPHABET.length);
    segment += REGISTRATION_CODE_ALPHABET.charAt(index);
  }
  return segment;
}

export function generateRegistrationCode(): string {
  return `OAK-${generateCodeSegment()}-${generateCodeSegment()}`;
}
