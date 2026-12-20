const videoId = /^[\w-]{11}$/;

export function readVideoId(input) {
  const value = input.trim();
  if (videoId.test(value)) return value;
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value);
    const host = url.hostname.toLowerCase();
    const [, section, pathId] = url.pathname.split('/');
    const id = host === 'youtu.be' ? section
      : ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'www.youtube-nocookie.com'].includes(host)
        ? section === 'watch' ? url.searchParams.get('v')
          : ['shorts', 'live', 'embed', 'v'].includes(section) ? pathId : null
        : null;
    return id && videoId.test(id) ? id : null;
  } catch {
    return null;
  }
}

const timestamp = /\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/g;

export function parseLyrics(text, language) {
  const segmenter = new Intl.Segmenter(language, { granularity: 'word' });
  const lines = text.split(/\r?\n/).map(line => line.replace(timestamp, '').trim())
    .filter(line => line && !/^\[.+\]$/.test(line))
    .map(line => [...segmenter.segment(line)]);
  const words = lines.flatMap(line => line.filter(part => part.isWordLike).map(part => normalize(part.segment, language)));
  return { lines, words };
}

function normalize(word, language) {
  const lower = word.toLocaleLowerCase(language);
  return lower.replace(/['’]/g, '').replace(/\p{Script=Latin}\p{M}*/gu, latin => latin.normalize('NFD').replace(/\p{M}/gu, ''));
}

export function matchWords(words, from, transcript, language) {
  const heard = parseLyrics(transcript, language).words;
  let cursor = from;
  for (const word of heard) {
    if (word === words[cursor]) cursor++;
    if (cursor >= words.length) break;
  }
  return cursor;
}

export function songQuery(title, author = '') {
  const description = /\b(?:official|video|audio|lyrics?|visualizer|remaster(?:ed)?|\d{4} remaster|[48]k|hd)\b/i;
  const clean = title
    .replace(/\([^)]*\)|\[[^\]]*\]/g, part => description.test(part) ? ' ' : part)
    .replace(/\s+(?:\||[-–—])\s+(?:(?:official|music) )?(?:lyrics?|video|audio|visualizer).*$/i, '')
    .replace(/\s+/g, ' ').trim();
  const artist = author.replace(/\s*-\s*Topic$/i, '').trim();
  return /\s[-–—]\s/.test(clean) || !/\s*-\s*Topic$/i.test(author) ? clean : clean + ' ' + artist;
}

export function automaticMatch(records, query) {
  const simplify = text => (text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).sort().join(' ');
  const exact = simplify(query);
  return records.find(record => simplify(record.trackName + ' ' + record.artistName) === exact)
    ?? records.find(record => simplify(record.trackName) === exact);
}
