// App languages. English is the source; Filipino covers navigation, player, settings, studio, library and common messages.
// Missing keys fall back to English, so a partially translated screen never shows a raw key.
export const LANGS = { en: 'English', fil: 'Filipino' };
const D = {
  en: {
    home: 'Home', explore: 'Explore', library: 'Library', downloads: 'Storage', studio: 'Audio Studio', studioShort: 'Studio', assistant: 'Assistant', stats: 'Stats', settings: 'Settings', admin: 'Admin',
    morning: 'Good morning', afternoon: 'Good afternoon', evening: 'Good evening', songsReady: '{n} songs ready to play, even offline.', addOwn: 'Add your own music and it stays on this device, ready offline.',
    playAll: 'Play all', shuffle: 'Shuffle', askLuma: 'Ask LUMA', addMusic: 'Add your music', recentlyPlayed: 'Recently played', recentlyAdded: 'Recently added', seeAll: 'See all', recommended: 'Recommended for you',
    libraryEmpty: 'Your library is empty.', songs: 'Songs', favorites: 'Favorites', playlists: 'Playlists', albums: 'Albums', artists: 'Artists', history: 'History', back: 'Back', play: 'Play', delete: 'Delete',
    newPlaylist: 'New playlist', create: 'Create', cancel: 'Cancel', close: 'Close', save: 'Save', search: 'Search', song: 'Song', lyrics: 'Lyrics', queue: 'Queue', volume: 'Volume',
    nothingPlaying: 'Nothing playing', previous: 'Previous', next: 'Next', playPause: 'Play or pause', repeat: 'Repeat', favorite: 'Favorite', more: 'More options',
    appearance: 'Appearance', playback: 'Playback', language: 'Language', yourData: 'Your data', account: 'Account', accessibility: 'Accessibility', devices: 'Devices', security: 'Security',
    sleepTimer: 'Sleep timer', off: 'Off', endOfTrack: 'End of track', exportBackup: 'Export backup', importBackup: 'Import backup', deleteLocal: 'Delete all local data',
    offline: 'Offline — your downloaded music still plays', online: 'Back online', synced: 'Synced', syncing: 'Syncing…', syncError: 'Sync failed — will retry', syncOffline: 'Offline — will sync later', localMode: 'Local mode',
    eq: '10-band equalizer', pitch: 'Pitch (semitones)', pitchHint: 'Changes key without changing speed (phase vocoder).', speed: 'Speed', keepPitch: 'Keep pitch when changing speed',
    vocalTools: 'Vocal tools (approximate)', instrumental: 'Instrumental', vocalOnly: 'Vocal-only', storage: 'Storage', importAudio: 'Import audio files', onDevice: 'On this device',
    voiceAsk: 'Allow microphone?', voiceWhy: 'LUMA TUNE uses your microphone only while the mic button is on, to understand commands like “pause” or “play Like That”. Speech is processed by your browser’s speech service. You can use the buttons below instead.',
    allow: 'Allow microphone', useButtons: 'Use buttons instead', listening: 'Listening…', fullscreen: 'Full screen', exitFullscreen: 'Exit full screen', autoScroll: 'Auto-scroll', syncTool: 'Tap-to-sync',
    importLrc: 'Import .lrc', exportLrc: 'Export .lrc', findOnline: 'Find online', edit: 'Edit', noLyrics: 'No lyrics for this song yet.', plainLyrics: 'Plain lyrics (not time-synced)', wordSynced: 'Word-by-word synced',
    welcome: 'Welcome to LUMA TUNE', welcomeBody: 'A free music player that works offline. Import songs you own, tune them in the Audio Studio, and sync across devices with a free account.', exploreFirst: 'Explore first',
    notifications: 'Notifications', caughtUp: 'You are all caught up.', unsupported: 'Unsupported or damaged file', skipped: 'Skipped “{t}” (cannot be played)',
  },
  fil: {
    home: 'Home', explore: 'Tuklasin', library: 'Library', downloads: 'Imbakan', studio: 'Audio Studio', studioShort: 'Studio', assistant: 'Katulong', stats: 'Istatistika', settings: 'Settings', admin: 'Admin',
    morning: 'Magandang umaga', afternoon: 'Magandang hapon', evening: 'Magandang gabi', songsReady: '{n} kanta ang handang patugtugin, kahit offline.', addOwn: 'Idagdag ang sarili mong musika; mananatili ito sa device na ito at gagana offline.',
    playAll: 'Patugtugin lahat', shuffle: 'I-shuffle', askLuma: 'Tanungin si LUMA', addMusic: 'Magdagdag ng musika', recentlyPlayed: 'Kamakailang pinatugtog', recentlyAdded: 'Bagong idinagdag', seeAll: 'Tingnan lahat', recommended: 'Inirerekomenda para sa iyo',
    libraryEmpty: 'Wala pang laman ang library mo.', songs: 'Mga kanta', favorites: 'Mga paborito', playlists: 'Mga playlist', albums: 'Mga album', artists: 'Mga artist', history: 'Kasaysayan', back: 'Bumalik', play: 'Patugtugin', delete: 'Burahin',
    newPlaylist: 'Bagong playlist', create: 'Gumawa', cancel: 'Kanselahin', close: 'Isara', save: 'I-save', search: 'Maghanap', song: 'Kanta', lyrics: 'Liriko', queue: 'Pila', volume: 'Lakas ng tunog',
    nothingPlaying: 'Walang tumutugtog', previous: 'Nakaraan', next: 'Susunod', playPause: 'Patugtugin o ihinto', repeat: 'Ulitin', favorite: 'Paborito', more: 'Iba pang opsyon',
    appearance: 'Itsura', playback: 'Pagpapatugtog', language: 'Wika', yourData: 'Iyong data', account: 'Account', accessibility: 'Accessibility', devices: 'Mga device', security: 'Seguridad',
    sleepTimer: 'Sleep timer', off: 'Patay', endOfTrack: 'Pagkatapos ng kanta', exportBackup: 'I-export ang backup', importBackup: 'I-import ang backup', deleteLocal: 'Burahin ang lahat ng lokal na data',
    offline: 'Offline — tutugtog pa rin ang na-download mong musika', online: 'Online na ulit', synced: 'Naka-sync', syncing: 'Nagsi-sync…', syncError: 'Pumalya ang sync — susubukan ulit', syncOffline: 'Offline — magsi-sync mamaya', localMode: 'Lokal na mode',
    eq: '10-band equalizer', pitch: 'Pitch (semitone)', pitchHint: 'Binabago ang tono nang hindi binabago ang bilis (phase vocoder).', speed: 'Bilis', keepPitch: 'Panatilihin ang pitch kapag binago ang bilis',
    vocalTools: 'Vocal tools (tantiya lamang)', instrumental: 'Instrumental', vocalOnly: 'Boses lamang', storage: 'Imbakan', importAudio: 'Mag-import ng audio', onDevice: 'Nasa device na ito',
    voiceAsk: 'Payagan ang mikropono?', voiceWhy: 'Ginagamit lang ng LUMA TUNE ang mikropono habang naka-on ang mic button, para maintindihan ang mga utos tulad ng “ihinto” o “patugtugin ang Like That”. Ang browser mo ang nagpoproseso ng boses. Puwede mo ring gamitin ang mga button sa ibaba.',
    allow: 'Payagan ang mikropono', useButtons: 'Gamitin ang mga button', listening: 'Nakikinig…', fullscreen: 'Buong screen', exitFullscreen: 'Lumabas sa buong screen', autoScroll: 'Awtomatikong pag-scroll', syncTool: 'I-tap para i-sync',
    importLrc: 'Mag-import ng .lrc', exportLrc: 'Mag-export ng .lrc', findOnline: 'Hanapin online', edit: 'I-edit', noLyrics: 'Wala pang liriko ang kantang ito.', plainLyrics: 'Simpleng liriko (walang oras)', wordSynced: 'Naka-sync bawat salita',
    welcome: 'Maligayang pagdating sa LUMA TUNE', welcomeBody: 'Libreng music player na gumagana offline. Mag-import ng sarili mong kanta, ayusin ang tunog sa Audio Studio, at mag-sync sa iba’t ibang device gamit ang libreng account.', exploreFirst: 'Tumingin muna',
    notifications: 'Mga abiso', caughtUp: 'Wala kang bagong abiso.', unsupported: 'Hindi suportado o sirang file', skipped: 'Nilaktawan ang “{t}” (hindi ma-play)',
  }
};
let cur = 'en';
export const setLang = l => { cur = D[l] ? l : 'en'; if (typeof document !== 'undefined') document.documentElement.lang = cur === 'fil' ? 'fil' : 'en'; return cur; };
export const getLang = () => cur;
export function t(key, vars) { let s = (D[cur] && D[cur][key]) ?? D.en[key] ?? key; if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll('{' + k + '}', String(v)); return s; }
export const dictKeys = l => Object.keys(D[l] || {});
// v4.1: new UI strings are written in English and looked up in the Filipino dictionary (js/i18n-fil.js).
// tests/unit.test.mjs checks that every tr('…') string in the app has a Filipino entry.
import { FIL } from './i18n-fil.js';
export function tr(en, vars) { if (vars && +vars.n === 1) en = en.replace(/\{n\} (\w+?)s\b/, '{n} $1'); let s = cur === 'fil' ? (FIL[en] ?? en) : en; if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll('{' + k + '}', String(v)); return s; }
