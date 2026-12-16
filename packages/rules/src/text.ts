/** Text with case and white space evened out, for telling whether two texts say the same. */
export const evenText = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();
