// Builds public/og.png (1200x630), the preview image for shared links.
// Run: node scripts/og-image.mjs
import { readFileSync } from 'node:fs';
import sharp from 'sharp';

const logo = readFileSync('public/favicon.svg', 'utf8')
  .replace(/<\?xml[^>]*>/, '')
  .replace('<svg', '<svg x="120" y="155" width="320" height="320"');

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#0F3550"/>
  ${logo}
  <text x="500" y="290" font-family="Helvetica, Arial, sans-serif" font-size="84" font-weight="800" fill="#FFFFFF">ZS Informa</text>
  <text x="502" y="360" font-family="Helvetica, Arial, sans-serif" font-size="38" fill="#FFB547">Región de Los Lagos</text>
  <text x="502" y="420" font-family="Helvetica, Arial, sans-serif" font-size="30" fill="#C9D6E2">Lo importante, en 3 o 4 líneas y con la fuente.</text>
</svg>`;

await sharp(Buffer.from(svg)).png().toFile('public/og.png');
console.log('public/og.png written');
