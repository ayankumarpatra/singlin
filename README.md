# Singlin

A karaoke app built with Tailwind CSS, vanilla JavaScript, and a small Node.js server.

## Run locally

Use Node.js 20 or later. From the project folder, start the development server.

```sh
npm run dev
```

Open [Singlin](http://127.0.0.1:4173) in desktop Chrome or a current desktop Firefox. The compiled stylesheet is included, so the app can start before you install the build tools. The dev server restarts when `server.js` changes. Use `npm start` to run without watching for changes.

## Sing along

1. Paste a YouTube video URL and choose **Load song**. Singlin searches LRCLIB using the video title.
2. If lookup misses, use **Paste lyrics** to search by song and artist or enter your own. **Try a demo** loads practice lyrics without a video.
3. Choose the lyrics language and press **Start singing**. Allow microphone access when prompted. The backing track starts at 15% and the lyric highlight follows the lyrics the browser recognizes.
4. If recognition stalls, sing the underlined word again or choose a lyric line to resume from it. **Reset** returns to the beginning.

YouTube playback requires a video that allows embedding. Automatic lyrics depend on the [LRCLIB catalog](https://lrclib.net/).

The browser handles speech recognition. Depending on the browser, it may send microphone audio to its recognition provider. The Singlin server receives no microphone audio.

### Microphone in Firefox

Use a current desktop Firefox. In **Settings → AI Controls**, enable **Speech recognition**. On the first use for a language, approve the model download and then allow the separate microphone prompt. Firefox transcribes locally once the model is installed. If you previously blocked the microphone, clear that decision beside the address bar and press **Start singing** again.

## Build the stylesheet

Run these commands after editing `style.css` or changing Tailwind classes in `public/index.html`.

```sh
npm ci
npm run build
```

Commit the updated `public/style.css` with the source changes so the app can run with the compiled styles.
