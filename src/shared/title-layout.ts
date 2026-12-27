import type { Clip, Timeline } from './model'

// Printable ASCII advance widths (2048 units/em) from Inter 740, Segoe UI Bold
// and Arial Bold respectively. Compare whole lines in each font so the host,
// browser and Quick renderer agree even when they use different fonts.
const advances = [
  [
    470, 709, 1158, 1334, 1345, 2091, 1385, 707, 777, 777, 1164, 1396, 699, 961, 699, 805, 1395, 891,
    1296, 1331, 1395, 1283, 1340, 1196, 1344, 1340, 699, 716, 1396, 1396, 1396, 1162, 2097, 1548, 1358,
    1518, 1479, 1246, 1201, 1539, 1531, 579, 1201, 1488, 1158, 1918, 1564, 1580, 1331, 1595, 1349, 1345,
    1375, 1495, 1548, 2142, 1531, 1514, 1372, 777, 805, 777, 1002, 982, 762, 1195, 1297, 1211, 1297,
    1224, 825, 1300, 1286, 565, 565, 1198, 565, 1881, 1285, 1261, 1297, 1297, 844, 1158, 763, 1286, 1241,
    1751, 1200, 1246, 1179, 975, 775, 975, 1396,
  ],
  [
    565, 670, 1010, 1213, 1178, 1776, 1740, 600, 756, 756, 932, 1448, 555, 828, 555, 908, 1178, 1178,
    1178, 1178, 1178, 1178, 1178, 1178, 1178, 1178, 555, 555, 1448, 1448, 1448, 897, 1954, 1440, 1313,
    1278, 1510, 1090, 1065, 1456, 1569, 649, 912, 1329, 1047, 1960, 1618, 1553, 1258, 1553, 1337, 1148,
    1200, 1481, 1366, 2058, 1342, 1243, 1243, 756, 893, 756, 1448, 850, 643, 1102, 1270, 983, 1268, 1108,
    785, 1268, 1233, 582, 582, 1145, 582, 1876, 1239, 1252, 1270, 1268, 815, 901, 797, 1239, 1110, 1633,
    1131, 1102, 981, 756, 668, 756, 1448,
  ],
  [
    569, 682, 971, 1139, 1139, 1821, 1479, 487, 682, 682, 797, 1196, 569, 682, 569, 569, 1139, 1139,
    1139, 1139, 1139, 1139, 1139, 1139, 1139, 1139, 682, 682, 1196, 1196, 1196, 1251, 1997, 1479, 1479,
    1479, 1479, 1366, 1251, 1593, 1479, 569, 1139, 1479, 1251, 1706, 1479, 1593, 1366, 1593, 1479, 1366,
    1251, 1479, 1366, 1933, 1366, 1366, 1251, 682, 569, 682, 1196, 1139, 682, 1139, 1251, 1139, 1251,
    1139, 682, 1251, 1251, 569, 569, 1139, 569, 1821, 1251, 1251, 1251, 1251, 797, 1139, 682, 1251, 1139,
    1593, 1139, 1139, 1024, 797, 573, 797, 1196,
  ],
]
const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' })

function wrap(text: string, limit: number) {
  const lines: string[] = []
  for (const paragraph of text.replace(/\t/g, '        ').replace(/\r\n?/g, '\n').split('\n')) {
    let line = ''
    const widths = advances.map(() => 0)
    function flush() {
      lines.push(line.trimEnd())
      line = ''
      widths.fill(0)
    }
    function append(part: string) {
      const glyphs = Array.from(graphemes.segment(part), ({ segment }) => segment)
      const sizes = advances.map((font) =>
        glyphs.reduce((sum, g) => sum + (font[g.charCodeAt(0) - 32] ?? 2048), 0),
      )
      if (widths.some((width, i) => width + sizes[i] > limit)) {
        if (line) {
          flush()
          if (!part.trim()) return
        }
        if (glyphs.length > 1 && sizes.some((size) => size > limit)) {
          glyphs.forEach(append)
          return
        }
      }
      line += part
      sizes.forEach((size, i) => (widths[i] += size))
    }
    paragraph.match(/\s+|\S+/gu)?.forEach(append)
    flush()
  }
  return lines
}

export function titleLayout(
  title: Pick<Clip, 'text' | 'fontSize' | 'position' | 'autoTitle'>,
  { width, height }: Pick<Timeline, 'width' | 'height'>,
) {
  const fontSize = title.fontSize ?? 64
  const lineHeight = fontSize * 1.12
  const lines = wrap(title.text ?? '', (width * 0.92 * 2048) / fontSize)
  const blockHeight = lines.length * lineHeight
  const top =
    title.autoTitle !== undefined
      ? title.autoTitle * height
      : title.position === 'top'
        ? height * 0.1
        : title.position === 'bottom'
          ? height * 0.9 - blockHeight
          : (height - blockHeight) / 2
  return { lines, top, lineHeight, fontSize, blockHeight }
}
