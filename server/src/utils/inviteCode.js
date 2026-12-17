import crypto from 'node:crypto';

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const INVITE_CODE_LENGTH = 8;

export const generateInviteCode = () => {
  let code = '';
  for (let i = 0; i < INVITE_CODE_LENGTH; i += 1) {
    const index = crypto.randomInt(0, INVITE_ALPHABET.length);
    code += INVITE_ALPHABET[index];
  }
  return code;
};

export const normalizeInviteCode = (value) => {
  if (typeof value !== 'string') {
    return '';
  }
  return value.replace(/[\s-]+/g, '').toUpperCase();
};
