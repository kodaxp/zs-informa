import { htmlToText } from '../text.ts';
import { toIso, type RawItem } from './types.ts';

const TITLE_MAX = 140;

function titleFrom(text: string): string {
  const body = text.replace(/^(#\S+\s+)+/, '');
  const end = body.search(/\.(\s|$)/);
  const sentence = end >= 0 ? body.slice(0, end + 1) : body;
  if (sentence.length <= TITLE_MAX) return sentence;
  const cut = sentence.slice(0, TITLE_MAX);
  return `${cut.slice(0, cut.lastIndexOf(' '))}…`;
}

/** Public channel preview (https://t.me/s/<channel>). Posts without text (photos, stickers) are skipped. */
export function parseTelegram(html: string): RawItem[] {
  const out: RawItem[] = [];
  for (const block of html.split(/(?=<div class="tgme_widget_message_wrap)/)) {
    const post = /data-post="([^"]+)"/.exec(block)?.[1];
    const rawText = /<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(block)?.[1];
    const publicado = toIso(/<time datetime="([^"]+)"/.exec(block)?.[1]);
    if (!post || !rawText || !publicado) continue;
    const texto = htmlToText(rawText);
    if (!texto) continue;
    out.push({ titulo: titleFrom(texto), texto, url: `https://t.me/${post}`, publicado_en: publicado, medio: null });
  }
  return out;
}
