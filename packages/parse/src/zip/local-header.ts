/** A zip local file header (APPNOTE 4.3.7): its signature and its size before the name. */
export const LOCAL_SIGNATURE = 0x04034b50;
export const LOCAL_BYTES = 30;

/** General-purpose flag bits (APPNOTE 4.4.4) the checks read. */
export const ENCRYPTED_FLAG = 0x0001;
/** Bit 3: the entry's CRC and sizes follow its data, in a data descriptor. */
export const DATA_DESCRIPTOR_FLAG = 0x0008;
/** Bit 11: the name is UTF-8. */
export const UTF8_FLAG = 0x0800;
