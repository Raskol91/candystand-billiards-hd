import { imagegenBitmap } from './hd-imagegen.js';

export function sharpenTitle(member, originalCanvas) {
  return member.lib === 1 && member.slot === 61 ? imagegenBitmap(member, originalCanvas) : originalCanvas;
}
