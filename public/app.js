import { automaticMatch, matchWords, parseLyrics, readVideoId, songQuery } from './lyrics.js';

const ui = Object.fromEntries([...document.querySelectorAll('[id]')].map(element => [element.id, element]));
const language = ui.language;
const SpeechRecognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
const isFirefox = /Firefox\//.test(navigator.userAgent);
const canRecognize = window.isSecureContext && SpeechRecognition
  && (!isFirefox || (typeof SpeechRecognition.install === 'function' && navigator.mediaDevices?.getUserMedia));
const firefoxSetupHelp = 'In Firefox Settings → AI Controls, enable Speech recognition and approve the model download when prompted.';
const demoLyrics = 'Light in the window\nFeet on the floor\nI hear the rhythm\nAnd sing a little more\nRaise up your voice\nLet it carry through\nOne note at a time\nThe melody is you';

let sourceLyrics = '';
let words = [];
let spans = [];
let lines = [];
let committed = 0;
let painted = 0;
let currentWord;
let currentLine;
let recognizer;
let micSetup;
let microphoneTrack;
let restartTimer;
let listening = false;
let track;
let player;
let playerReady = false;
let playerApi;
let lyricSearch;
let autoSearch;
let readyTimer;

function message(id, value, error = false) {
  const element = ui[id];
  element.textContent = value;
  element.dataset.error = String(error);
  element.hidden = !value;
}

function refreshMic() {
  ui['mic-indicator'].dataset.live = String(listening);
  ui['mic-state'].textContent = listening ? 'Mic on' : micSetup || recognizer ? 'Mic connecting' : 'Mic off';
  ui['sing-label'].textContent = micSetup ? 'Cancel setup' : recognizer ? 'Stop listening' : 'Start singing';
  ui.sing.disabled = !canRecognize || !words.length || committed >= words.length;
  language.disabled = Boolean(micSetup || recognizer);
}

function stopListening(status) {
  clearTimeout(restartTimer);
  micSetup?.abort();
  micSetup = undefined;
  const active = recognizer;
  recognizer = undefined;
  listening = false;
  microphoneTrack?.stop();
  microphoneTrack = undefined;
  active?.abort();
  drawProgress(committed);
  if (status) message('mic-status', status);
  refreshMic();
}

function drawProgress(position) {
  for (let i = Math.min(painted, position); i < Math.max(painted, position); i++) {
    spans[i].dataset.sung = String(i < position);
  }
  painted = position;
  currentWord?.removeAttribute('aria-current');
  currentWord = spans[position];
  currentWord?.setAttribute('aria-current', 'true');
  const nextLine = lines[position];
  if (currentLine !== nextLine) {
    currentLine?.classList.remove('current-line');
    currentLine = nextLine;
    if (nextLine) {
      nextLine.classList.add('current-line');
      const viewport = ui['lyrics-display'];
      const offset = nextLine.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
      if (offset < 0 || offset + nextLine.offsetHeight > viewport.clientHeight - 18) {
        viewport.scrollTop += offset - 24;
      }
    }
  }
  ui.progress.max = words.length || 1;
  ui.progress.value = position;
  ui['word-count'].textContent = position + ' / ' + words.length;
}

function setLyrics(text) {
  const parsed = parseLyrics(text, language.value);
  if (text && !parsed.words.length) return false;
  stopListening();
  sourceLyrics = text;
  words = parsed.words;
  spans = [];
  lines = [];
  committed = 0;
  painted = 0;
  currentWord = undefined;
  currentLine = undefined;
  const content = document.createDocumentFragment();
  for (const parts of parsed.lines) {
    if (!parts.some(part => part.isWordLike)) continue;
    const start = spans.length;
    const line = document.createElement('button');
    line.className = 'lyric-line';
    line.type = 'button';
    line.title = 'Start from this line';
    for (const part of parts) {
      if (part.isWordLike) {
        const span = document.createElement('span');
        span.className = 'lyric-word';
        span.textContent = part.segment;
        line.append(span);
        spans.push(span);
        lines.push(line);
      } else {
        line.append(part.segment);
      }
    }
    line.addEventListener('click', () => {
      committed = start;
      stopListening('Start singing to continue from this line.');
    });
    content.append(line);
  }
  ui['lyric-lines'].replaceChildren(content);
  ui['lyric-lines'].hidden = !words.length;
  ui['empty-lyrics'].hidden = Boolean(words.length);
  ui['edit-lyrics'].lastChild.textContent = words.length ? ' Edit lyrics' : ' Paste lyrics';
  ui.reset.disabled = !words.length;
  ui['lyrics-display'].scrollTop = 0;
  drawProgress(0);
  let micHint = 'Load lyrics to enable the microphone. Headphones help keep the backing track out of the mic.';
  if (!window.isSecureContext) {
    micHint = 'Open Singlin on localhost or over HTTPS to use the microphone.';
  } else if (!canRecognize) {
    micHint = isFirefox
      ? 'This version of Firefox does not expose on-device speech recognition. Update desktop Firefox or try desktop Chrome.'
      : 'Microphone recognition is unavailable in this browser. Try desktop Chrome.';
  } else if (words.length) {
    micHint = isFirefox ? 'Allow the Firefox speech model download if prompted, then allow microphone access.'
      : 'Allow mic access when prompted. Headphones help the mic hear your voice.';
  }
  message('mic-status', micHint, !canRecognize);
  refreshMic();
  return true;
}

function startRecognition() {
  let session;
  try {
    session = new SpeechRecognition();
    if (isFirefox) session.processLocally = true;
  } catch (error) {
    micError(error.name === 'NotAllowedError' && isFirefox ? firefoxSetupHelp
      : 'The browser could not initialize speech recognition.');
    return false;
  }
  session.lang = language.value;
  session.continuous = true;
  session.interimResults = true;
  session.onstart = () => {
    if (recognizer !== session) return;
    listening = true;
    message('mic-status', 'Listening. Sing the underlined word to continue.');
    refreshMic();
  };
  session.onresult = event => {
    if (recognizer !== session) return;
    let preview = committed;
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      if (result.isFinal) {
        committed = matchWords(words, committed, result[0].transcript, session.lang);
        preview = committed;
      } else {
        preview = matchWords(words, preview, result[0].transcript, session.lang);
      }
    }
    drawProgress(preview);
    if (committed >= words.length) stopListening('Song complete! Reset the lyrics to sing again.');
  };
  session.onerror = event => {
    if (recognizer !== session || ['no-speech', 'aborted'].includes(event.error)) return;
    const errors = {
      'not-allowed': 'Microphone access was blocked. Allow it in your browser and try again.',
      'service-not-allowed': isFirefox ? 'Firefox could not start its speech model. ' + firefoxSetupHelp
        : 'This browser blocked speech recognition. Try desktop Chrome.',
      'audio-capture': 'No microphone was detected. Connect one and try again.',
      'language-not-supported': 'Speech recognition is unavailable for this language. Try another lyrics language.',
      network: 'Speech recognition lost its connection. Try starting again.',
    };
    micError(errors[event.error] ?? 'Microphone recognition stopped. Try starting again.');
  };
  session.onend = () => {
    if (recognizer !== session) return;
    listening = false;
    drawProgress(committed);
    refreshMic();
    restartTimer = setTimeout(() => {
      if (recognizer === session) startRecognition();
    }, 300);
  };
  recognizer = session;
  try {
    message('mic-status', 'Starting speech recognition…');
    refreshMic();
    if (microphoneTrack) session.start(microphoneTrack);
    else session.start();
    return true;
  } catch (error) {
    micError(error.name === 'NotAllowedError'
      ? isFirefox ? firefoxSetupHelp : 'Microphone access was blocked. Allow it in your browser and try again.'
      : 'The browser could not start speech recognition. Try updating your browser or reopening this tab.');
    return false;
  }
}

function micError(text) {
  stopListening();
  message('mic-status', text, true);
}

function playBackingTrack() {
  if (playerReady && player.getPlayerState() !== YT.PlayerState.PLAYING) player.playVideo();
}

async function startFirefoxMicrophone() {
  const setup = new AbortController();
  micSetup = setup;
  refreshMic();
  message('mic-status', 'Preparing Firefox speech recognition. Approve the language model download if Firefox asks.');
  const options = { langs: [language.value], processLocally: true, quality: 'dictation' };
  let installed;
  try {
    installed = await SpeechRecognition.install(options);
  } catch {
    if (!setup.signal.aborted) micError('Firefox could not prepare speech recognition. ' + firefoxSetupHelp);
    return;
  }
  if (setup.signal.aborted) return;
  if (!installed) {
    micError('The Firefox speech model is unavailable or could not be installed. ' + firefoxSetupHelp + ' You can also try English.');
    return;
  }
  message('mic-status', 'Allow microphone access in the Firefox prompt.');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (error) {
    if (setup.signal.aborted) return;
    const errors = {
      NotAllowedError: 'Firefox blocked microphone access. Clear the microphone block beside the address bar and try again.',
      NotFoundError: 'Firefox could not find a microphone. Connect one and try again.',
      NotReadableError: 'Firefox could not read the microphone. Check Windows microphone access and close other apps using it.',
    };
    micError(errors[error.name] ?? 'Firefox could not open the microphone. Check your browser and system microphone permissions.');
    return;
  }
  if (setup.signal.aborted) {
    stream.getTracks().forEach(track => track.stop());
    return;
  }
  micSetup = undefined;
  const audioTrack = stream.getAudioTracks()[0];
  if (!audioTrack || audioTrack.readyState !== 'live') {
    micError('The microphone disconnected. Reconnect it and try again.');
    return;
  }
  microphoneTrack = audioTrack;
  audioTrack.addEventListener('ended', () => {
    if (microphoneTrack === audioTrack) micError('The microphone disconnected. Reconnect it and try again.');
  }, { once: true });
  if (startRecognition()) playBackingTrack();
}

ui.sing.addEventListener('click', () => {
  if (micSetup || recognizer) {
    stopListening(micSetup ? 'Microphone setup cancelled.' : 'Microphone paused.');
  } else if (isFirefox) {
    void startFirefoxMicrophone();
  } else if (startRecognition()) {
    playBackingTrack();
  }
});
ui.reset.addEventListener('click', () => {
  committed = 0;
  stopListening('Lyrics reset. Press Start singing when you’re ready.');
  ui['lyrics-display'].scrollTop = 0;
  if (playerReady) {
    player.pauseVideo();
    player.seekTo(0, true);
  }
});
language.addEventListener('change', () => setLyrics(sourceLyrics));
ui.volume.addEventListener('input', () => {
  ui['volume-label'].textContent = ui.volume.value + '%';
  if (playerReady) player.setVolume(Number(ui.volume.value));
});

function loadPlayerApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (playerApi) return playerApi;
  playerApi = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    const failed = () => {
      playerApi = undefined;
      script.remove();
      reject(new Error('YouTube player unavailable'));
    };
    const timer = setTimeout(failed, 10000);
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timer);
      resolve(window.YT);
    };
    script.onerror = () => {
      clearTimeout(timer);
      failed();
    };
    document.head.append(script);
  });
  return playerApi;
}

async function mountPlayer(selected) {
  clearTimeout(readyTimer);
  player?.destroy();
  player = undefined;
  playerReady = false;
  ui['video-mount'].replaceChildren();
  try {
    const api = await loadPlayerApi();
    if (track !== selected) return;
    const mount = document.createElement('div');
    ui['video-mount'].append(mount);
    player = new api.Player(mount, {
      videoId: selected.id,
      playerVars: { playsinline: 1, origin: location.origin, rel: 0 },
      events: {
        onReady(event) {
          if (track !== selected) return;
          clearTimeout(readyTimer);
          event.target.setVolume(Number(ui.volume.value));
          playerReady = true;
          message('video-status', 'Press play on the video, or start singing to play the backing track.');
        },
        onError() {
          if (track !== selected) return;
          clearTimeout(readyTimer);
          playerReady = false;
          message('video-status', 'This video could not play here. Try another YouTube link.', true);
        },
        onAutoplayBlocked() {
          if (track === selected) message('video-status', 'Press play on the YouTube player to start the track.');
        },
        onStateChange(event) {
          if (track === selected && event.data === api.PlayerState.PLAYING) message('video-status', '');
        },
      },
    });
    readyTimer = setTimeout(() => {
      if (track === selected && !playerReady) message('video-status', 'The YouTube player is taking longer than expected. Check the video or try loading it again.', true);
    }, 12000);
  } catch {
    if (track === selected) message('video-status', 'The YouTube player could not load. Check your connection and try again.', true);
  }
}

async function getJson(path, params, signal) {
  const response = await fetch(path + '?' + new URLSearchParams(params), { signal });
  if (!response.ok) throw new Error('Request failed');
  return response.json();
}

function useRecord(record) {
  return setLyrics(record.plainLyrics?.trim() || record.syncedLyrics?.trim() || '');
}

function cancelAutoSearch() {
  autoSearch?.abort();
  autoSearch = undefined;
}

async function findVideoLyrics(selected) {
  const request = new AbortController();
  autoSearch = request;
  try {
    const metadata = await getJson('/api/video', { id: selected.id }, request.signal);
    if (request.signal.aborted || track !== selected) return;
    ui['track-title'].textContent = metadata.title;
    const query = songQuery(metadata.title, metadata.author).slice(0, 240);
    ui['lyrics-query'].value = query;
    if (!query) throw new Error('No title');
    let records = await getJson('/api/lyrics', { q: query }, request.signal);
    if (request.signal.aborted || track !== selected) return;
    let match = automaticMatch(records, query);
    if (!match && !records.length && /\s[-–—]\s/.test(query)) {
      const [, title] = query.split(/\s[-–—]\s/, 2);
      if (title) records = await getJson('/api/lyrics', { q: title }, request.signal);
      if (request.signal.aborted || track !== selected) return;
      match = automaticMatch(records, query);
    }
    if (match && useRecord(match)) {
      message('lookup-status', 'Lyrics from LRCLIB · ' + match.trackName + ' by ' + match.artistName);
    } else {
      showResults(records);
      message('lookup-status', records.length
        ? 'Possible matches found. Open Paste lyrics to choose the right track.'
        : 'No lyrics found. Open Paste lyrics to search by title and artist or paste your own.');
    }
  } catch {
    if (!request.signal.aborted && track === selected) {
      message('lookup-status', 'Automatic lyrics lookup was unavailable. Open Paste lyrics to search or paste your own.');
    }
  }
}

ui['video-form'].addEventListener('submit', event => {
  event.preventDefault();
  const id = readVideoId(ui['video-url'].value);
  if (!id) {
    message('video-status', 'Enter a YouTube video link or video ID.', true);
    ui['video-url'].focus();
    return;
  }
  cancelAutoSearch();
  lyricSearch?.abort();
  const selected = { id };
  track = selected;
  setLyrics('');
  showResults([]);
  message('search-status', '');
  message('paste-status', '');
  ui['lyrics-query'].value = '';
  ui['video-placeholder'].hidden = true;
  ui['video-mount'].hidden = false;
  ui['track-details'].hidden = false;
  ui['track-title'].textContent = 'YouTube video';
  ui['youtube-link'].href = 'https://www.youtube.com/watch?v=' + id;
  message('video-status', 'Loading the YouTube player…');
  message('lookup-status', 'Looking for lyrics…');
  void mountPlayer(selected);
  void findVideoLyrics(selected);
});

function showResults(records) {
  const items = records.map(record => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button secondary compact';
    button.textContent = record.trackName + ' · ' + record.artistName;
    button.addEventListener('click', () => {
      if (!useRecord(record)) {
        message('search-status', 'These lyrics could not be read. Choose another result.', true);
        return;
      }
      cancelAutoSearch();
      message('lookup-status', 'Lyrics from LRCLIB · ' + record.trackName + ' by ' + record.artistName);
      ui['lyrics-dialog'].close();
    });
    item.append(button);
    return item;
  });
  ui['search-results'].replaceChildren(...items);
  ui['search-results'].hidden = !items.length;
}

ui['search-form'].addEventListener('submit', async event => {
  event.preventDefault();
  const query = ui['lyrics-query'].value.trim();
  if (!query) {
    message('search-status', 'Enter a song title or artist.', true);
    return;
  }
  cancelAutoSearch();
  if (!sourceLyrics) message('lookup-status', '');
  lyricSearch?.abort();
  const request = new AbortController();
  lyricSearch = request;
  showResults([]);
  message('search-status', 'Searching LRCLIB…');
  try {
    const records = await getJson('/api/lyrics', { q: query }, request.signal);
    if (request.signal.aborted) return;
    showResults(records);
    message('search-status', records.length ? 'Choose a matching song.' : 'No matches. Try a different search or paste the lyrics below.');
  } catch {
    if (!request.signal.aborted) message('search-status', 'Lyrics search is unavailable right now. You can paste lyrics below.', true);
  }
});

ui['edit-lyrics'].addEventListener('click', () => {
  ui['lyrics-input'].value = sourceLyrics;
  message('paste-status', '');
  ui['lyrics-dialog'].showModal();
});
ui['close-dialog'].addEventListener('click', () => ui['lyrics-dialog'].close());
ui['paste-form'].addEventListener('submit', event => {
  event.preventDefault();
  const text = ui['lyrics-input'].value.trim();
  if (!text || !setLyrics(text)) {
    message('paste-status', 'Enter lyrics with at least one word.', true);
    return;
  }
  cancelAutoSearch();
  message('lookup-status', '');
  ui['lyrics-dialog'].close();
});
ui.demo.addEventListener('click', () => {
  cancelAutoSearch();
  setLyrics(demoLyrics);
  message('lookup-status', 'Demo lyrics');
  if (playerReady) player.pauseVideo();
});
window.addEventListener('pagehide', () => stopListening());
setLyrics('');
