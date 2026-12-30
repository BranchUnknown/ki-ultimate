'use strict';

function validMessage(data) {
  let message;
  try { message = JSON.parse(data.toString()); } catch { return false; }
  if (!Array.isArray(message) || message.length !== 3) return false;
  const [kind, frame, value] = message;
  if (!Number.isSafeInteger(frame) || frame < 0 || frame > 100000) return false;
  if (kind === 'input') return Number.isInteger(value) && value >= 0 && value <= 1023;
  // lobby: character / stage select and rematch choices, URI-encoded JSON text (js/netplay/versus.js)
  if (kind === 'lobby') return typeof value === 'string' && value.length <= 400 && /^[A-Za-z0-9%._~*'()!-]*$/.test(value);
  if (kind === 'sync') return Number.isInteger(value) && value >= -64 && value <= 64;
  return kind === 'hash' && typeof value === 'string' && /^[a-f0-9]{8}$/.test(value);
}

module.exports = {validMessage};
