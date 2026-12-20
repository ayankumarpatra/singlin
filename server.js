import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/style.css', ['style.css', 'text/css']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/lyrics.js', ['lyrics.js', 'text/javascript']],
]);

function send(response, status, type, body) {
  response.writeHead(status, { 'Content-Type': type + '; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
  response.end(body);
}

async function fromService(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(7500),
    headers: { 'User-Agent': 'Singlin/1.0 (local karaoke app)' },
  });
  if (!response.ok) throw new Error('Upstream status ' + response.status);
  return response.json();
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  if (request.method !== 'GET') return send(response, 405, 'text/plain', 'Method not allowed');
  try {
    const file = files.get(url.pathname);
    if (file) {
      const [name, type] = file;
      const content = await readFile(new URL('./public/' + name, import.meta.url));
      return send(response, 200, type, content);
    }
    if (url.pathname === '/api/video') {
      const id = url.searchParams.get('id') ?? '';
      if (!/^[\w-]{11}$/.test(id)) return send(response, 400, 'text/plain', 'Invalid video ID');
      const endpoint = new URL('https://www.youtube.com/oembed');
      endpoint.searchParams.set('url', 'https://www.youtube.com/watch?v=' + id);
      endpoint.searchParams.set('format', 'json');
      const { title, author_name: author } = await fromService(endpoint);
      return send(response, 200, 'application/json', JSON.stringify({ title, author }));
    }
    if (url.pathname === '/api/lyrics') {
      const query = url.searchParams.get('q')?.trim();
      if (!query || query.length > 240) return send(response, 400, 'text/plain', 'Invalid lyrics query');
      const endpoint = new URL('https://lrclib.net/api/search');
      endpoint.searchParams.set('q', query);
      const matches = (await fromService(endpoint)).filter(record => !record.instrumental && (record.plainLyrics || record.syncedLyrics));
      return send(response, 200, 'application/json', JSON.stringify(matches.slice(0, 16)));
    }
    send(response, 404, 'text/plain', 'Not found');
  } catch {
    send(response, 502, 'text/plain', 'The requested service is unavailable.');
  }
});

const port = Number(process.env.PORT ?? '4173');
server.listen(port, '127.0.0.1', () => console.log('Singlin is running at http://127.0.0.1:' + server.address().port));
