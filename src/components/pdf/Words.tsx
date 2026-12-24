import { Image, Text } from '@react-pdf/renderer';

/** The PDF's font has Latin, Greek and Cyrillic letters. It prints any other script as wrong letters. */
const NOT_IN_FONT = /[^\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Common}\p{Script=Inherited}]|\p{Extended_Pictographic}/u;

interface Look { fontSize: number; color: string; fontWeight?: number }

// ponytail: a picture, so these words cannot be searched or copied. Embed a font per script if that is ever needed.
function drawn(text: string, { fontSize, color, fontWeight = 400 }: Look, width: number) {
  const canvas = document.createElement('canvas');
  const pen = canvas.getContext('2d');
  if (!pen) return null;
  const font = `${fontWeight} ${fontSize}px Inter, system-ui, sans-serif`;
  const wide = (line: string) => pen.measureText(line).width;
  pen.font = font;
  const lines: string[] = [];
  for (const word of text.split(/\s+/)) {
    const longer = `${lines.at(-1)} ${word}`;
    if (lines.length && wide(longer) <= width) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  const SHARP = 4, step = fontSize * 1.9; // Devanagari needs more height than Latin
  const size = { width: Math.min(width, Math.ceil(Math.max(...lines.map(wide)))), height: step * lines.length };
  canvas.width = size.width * SHARP;
  canvas.height = size.height * SHARP;
  pen.scale(SHARP, SHARP);
  pen.font = font;
  pen.fillStyle = color;
  pen.textBaseline = 'middle';
  lines.forEach((line, i) => pen.fillText(line, 0, step * (i + 0.5), size.width));
  return { src: canvas.toDataURL('image/png'), size };
}

/** Words somebody typed, in whatever script. */
export function Words({ children, look, style, width = 330 }: { children: string; look: Look; style?: object; width?: number }) {
  const picture = NOT_IN_FONT.test(children) ? drawn(children, look, width) : null;
  return picture ? <Image src={picture.src} style={{ ...style, ...picture.size }} /> : <Text style={{ ...look, ...style }}>{children}</Text>;
}
