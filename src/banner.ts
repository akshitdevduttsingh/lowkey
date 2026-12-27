/** The logo: a key. Each # is one pixel, so edit this drawing to change it. */
const PIXELS = [
  "..####..........",
  ".######.........",
  "##....##........",
  "##....##########",
  "##....##########",
  "##....##..##.##.",
  ".######...##.##.",
  "..####..........",
];

// The logo fades from one colour to the other. Each is [red, green, blue].
const TEAL = [45, 212, 191];
const VIOLET = [167, 139, 250];

/** The escape code for a column's colour, somewhere between teal and violet. */
function columnColour(x: number): string {
  const progress = x / (PIXELS[0].length - 1); // 0 at the left, 1 at the right
  const rgb = TEAL.map((start, i) => Math.round(start + (VIOLET[i] - start) * progress));
  return `\x1b[38;2;${rgb.join(";")}m`;
}

/** Fits two rows of pixels into one line of text, using half-height blocks. */
function drawLine(top: string, bottom: string, colour: boolean): string {
  let line = "";
  for (let x = 0; x < top.length; x++) {
    const up = top[x] === "#";
    const down = bottom[x] === "#";
    const char = up && down ? "█" : up ? "▀" : down ? "▄" : " ";
    line += colour ? columnColour(x) + char : char;
  }
  return colour ? `${line}\x1b[0m` : line;
}

/** The logo with one line of text beside each of its four rows. */
export function banner(info: [string, string, string, string], colour: boolean): string {
  const lines = info.map((text, i) => {
    const logo = drawLine(PIXELS[i * 2], PIXELS[i * 2 + 1], colour);
    const style = i === 0 ? "\x1b[1m" : "\x1b[2m"; // bold name, dim details
    return `  ${logo}   ${colour ? `${style}${text}\x1b[0m` : text}`;
  });
  return `\n${lines.join("\n")}\n`;
}
