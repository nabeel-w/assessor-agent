/**
 * Code page 437, bytes 0x80 to 0xFF: the charset of zip names written without the UTF-8 flag
 * (APPNOTE 4.4.4 and appendix D). Bytes below 0x80 are ASCII. No byte decodes to a C1 control,
 * which Windows-1252 left undefined bytes as.
 */
const UPPER_HALF =
  "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒ" +
  "áíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐" +
  "└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀" +
  "αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ";

/** `bytes` decoded as code page 437; every byte is one character. */
export function decodeCp437(bytes: Uint8Array): string {
  let text = "";
  for (const byte of bytes) {
    text += byte < 0x80 ? String.fromCharCode(byte) : (UPPER_HALF[byte - 0x80] as string);
  }
  return text;
}
