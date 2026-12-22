'use strict';

const jiosaavn = require('../jiosaavn');

// Local copies of catalog utilities to avoid circular dependency
function normalizeText(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function containsPhrase(text, phrase) {
  const words = normalizeText(text).split(' ').filter(Boolean);
  const phraseWords = normalizeText(phrase).split(' ').filter(Boolean);
  return phraseWords.length > 0
    && words.some((_, index) => phraseWords.every((word, offset) => words[index + offset] === word));
}

function primaryArtist(artist) {
  return String(artist || '')
    .split(/\s*(?:,|&| feat\.?| ft\.?| featuring )\s*/i)[0]
    .trim();
}

function cleanTrackTitle(title) {
  if (!title) return '';
  let cleaned = String(title);
  cleaned = cleaned.replace(/\[[^\]]*\]/g, '');
  cleaned = cleaned.replace(/\([^)]*\)/g, '');
  cleaned = cleaned.replace(/-\s*(?:Original\s+Motion\s+Picture\s+Soundtrack|Remaster|Live|Radio|Edit|Remix|Version|Audio|HD|Explicit)?\s*$/i, '');
  const colonIdx = cleaned.indexOf(':');
  if (colonIdx > 0) cleaned = cleaned.substring(0, colonIdx);
  cleaned = cleaned.replace(/['"]/g, '');
  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  return cleaned;
}

function cleanAlbumTitle(album) {
  if (!album) return '';
  let cleaned = String(album);
  cleaned = cleaned.replace(/\[[^\]]*\]/g, '');
  cleaned = cleaned.replace(/\([^)]*\)/g, '');
  cleaned = cleaned.replace(/-\s*(?:Original\s+Motion\s+Picture\s+Soundtrack|Remaster|Live|Radio|Edit|Remix|Version|Audio|HD|Explicit)?\s*$/i, '');
  const colonIdx = cleaned.indexOf(':');
  if (colonIdx > 0) cleaned = cleaned.substring(0, colonIdx);
  cleaned = cleaned.replace(/['"]/g, '');
  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  return cleaned;
}

function isNonOriginalVersionStrict(item, requestedTitle, requestedArtist) {
  const album = typeof item.album === 'string' ? item.album : item.album?.title;
  const artist = itemArtist(item, 'song');
  const candidateText = [item.title, album, item.subtitle, artist].filter(Boolean).join(' ');
  const normalizedCandidate = normalizeText(candidateText);
  const normalizedRequestedTitle = normalizeText(requestedTitle);
  const normalizedRequestedArtist = normalizeText(requestedArtist);

  for (const keyword of NON_ORIGINAL_VERSION_KEYWORDS) {
    if (containsPhrase(normalizedCandidate, keyword) &&
        !containsPhrase(normalizedRequestedTitle, keyword) &&
        !containsPhrase(normalizedRequestedArtist, keyword)) {
      return true;
    }
  }
  return false;
}

function itemTitle(item) {
  return String(item.title || item.name || item.trackName || '');
}

function itemArtist(item, kind) {
  if (kind === 'artist') return itemTitle(item);
  return primaryArtist(item.primaryArtist || item.artist || item.primaryArtists || item.artistName || '')
    .replace(/\s+-\s+topic$/i, '');
}

function artistsMatch(expectedArtist, actualArtist) {
  const expectedTokens = new Set(normalizeText(primaryArtist(expectedArtist))
    .split(' ')
    .filter((token) => token.length >= 2 && token !== 'the' && token !== 'and'));
  const actualTokens = new Set(normalizeText(primaryArtist(actualArtist))
    .split(' ')
    .filter((token) => token.length >= 2 && token !== 'the' && token !== 'and'));
  return expectedTokens.size > 0
    && expectedTokens.size === actualTokens.size
    && [...expectedTokens].every((token) => actualTokens.has(token));
}

function artistsPartialMatch(expectedArtist, actualArtist) {
  const expected = normalizeText(primaryArtist(expectedArtist));
  const actual = normalizeText(primaryArtist(actualArtist));
  if (!expected || !actual || actual === 'unknown artist') return false;
  const expectedWords = expected.split(' ').filter(Boolean);
  const actualWords = actual.split(' ').filter(Boolean);
  // Check if any significant word from expected appears in actual
  return expectedWords.some((word) => word.length >= 3 && actualWords.includes(word));
}

function durationWithinLimit(candidateDuration, trackDuration, limitSeconds) {
  if (!candidateDuration || !trackDuration) return false;
  return Math.abs(Number(candidateDuration) - Number(trackDuration)) <= limitSeconds;
}

const NON_ORIGINAL_VERSION_KEYWORDS = [
  'karaoke',
  'mashup',
  'remix',
  'mix',
  'dj',
  'bootleg',
  'flip',
  'tribute',
  'cover',
  'instrumental',
  'backing',
  'in the style',
  'made famous',
  'originally performed',
  'soundalike',
  'piano version',
  'acoustic version',
  'reprise',
  'slowed',
  'reverb',
  'lofi',
  'lo-fi',
  '8d',
  'nightcore',
  'sped up',
  'spedup',
  'ringtone',
  'bgm',
  'acapella',
  'acoustic',
  'live',
  'unplugged',
];

function bestMatchingTrackExtended(tracks, candidate, cleanTitle, cleanArtist, cleanAlbum) {
  const expectedTitle = normalizeText(cleanTitle);
  const expectedArtist = normalizeText(cleanArtist);
  const expectedAlbum = normalizeText(cleanAlbum);
  const requestedTitle = candidate.title;
  const requestedArtist = candidate.artist;
  const candidateDuration = candidate.duration;

  if (!expectedTitle) return null;

  const expectedWords = expectedTitle.split(' ').filter(Boolean);
  const expectedTokens = new Set(expectedWords);
  const knownArtist = expectedArtist && expectedArtist !== 'unknown artist';
  const knownAlbum = expectedAlbum && expectedAlbum !== expectedTitle;

  const ranked = tracks
    .filter((track) => !isNonOriginalVersionStrict(track, requestedTitle, requestedArtist))
    .filter((track) => durationWithinLimit(candidateDuration, track.duration, 15))
    .map((track) => {
      const trackTitle = normalizeText(cleanTrackTitle(itemTitle(track)));
      const trackTokens = new Set(trackTitle.split(' ').filter(Boolean));
      const sharedTokens = [...expectedTokens].filter((token) => trackTokens.has(token)).length;
      const titleSimilarity = sharedTokens / Math.max(expectedTokens.size, trackTokens.size, 1);
      const exactTitle = trackTitle === expectedTitle;
      const phraseMatch = trackTitle === expectedTitle
        || trackTitle.startsWith(`${expectedTitle} `)
        || trackTitle.endsWith(` ${expectedTitle}`)
        || trackTitle.includes(` ${expectedTitle} `);
      const trackArtist = itemArtist(track, 'song');
      const artistMatch = artistsMatch(expectedArtist, trackArtist);
      const trackAlbum = normalizeText(typeof track.album === 'string' ? track.album : track.album?.title || '');
      const albumMatch = knownAlbum && trackAlbum && (
        trackAlbum === expectedAlbum ||
        trackAlbum.startsWith(`${expectedAlbum} `) ||
        trackAlbum.endsWith(` ${expectedAlbum}`) ||
        trackAlbum.includes(` ${expectedAlbum} `)
      );
      const hasTrackArtist = normalizeText(trackArtist) && normalizeText(trackArtist) !== 'unknown artist';
      const contextMatch = Boolean(knownArtist && !hasTrackArtist
        && containsPhrase([trackAlbum, track.subtitle].filter(Boolean).join(' '), expectedArtist));
      const titleMatch = exactTitle
        || (phraseMatch && expectedWords.length > 1)
        || ((titleSimilarity >= 0.5 && artistMatch)
          || (titleSimilarity >= 0.75 && expectedTokens.size > 2));
      const verified = !knownArtist || artistMatch || contextMatch;
      const durationDifference = candidateDuration && track.duration
        ? Math.abs(Number(candidateDuration) - Number(track.duration))
        : 0;
      const score = (exactTitle ? 100 : phraseMatch ? 90 : titleSimilarity * 70)
        + (artistMatch ? 40 : expectedArtist ? -20 : 0)
        + (albumMatch ? 30 : 0)
        + (durationDifference <= 20 ? 5 : durationDifference > 60 ? -5 : 0)
        + Math.log10(Number(track.playCount) + 1);
      return { track, score, titleMatch, verified, titleSimilarity };
    })
    .sort((a, b) => b.score - a.score);

  return ranked.find((entry) => entry.titleMatch && entry.verified)?.track || null;
}

function bestMatchingTrackRelaxedTitle(tracks, candidate, cleanTitle, cleanArtist) {
  const expectedTitle = normalizeText(cleanTitle);
  const requestedTitle = candidate.title;
  const requestedArtist = candidate.artist;
  const candidateDuration = candidate.duration;

  if (!expectedTitle) return null;

  const ranked = tracks
    .filter((track) => !isNonOriginalVersionStrict(track, requestedTitle, requestedArtist))
    .filter((track) => durationWithinLimit(candidateDuration, track.duration, 10))
    .map((track) => {
      const trackTitle = normalizeText(cleanTrackTitle(itemTitle(track)));
      const exactTitle = trackTitle === expectedTitle;
      const phraseMatch = trackTitle === expectedTitle
        || trackTitle.startsWith(`${expectedTitle} `)
        || trackTitle.endsWith(` ${expectedTitle}`)
        || trackTitle.includes(` ${expectedTitle} `);
      const titleSimilarity = exactTitle ? 1.0 : phraseMatch ? 0.95 : 0;
      const trackArtist = itemArtist(track, 'song');
      const artistPartial = artistsPartialMatch(cleanArtist, trackArtist);
      const durationOk = durationWithinLimit(candidateDuration, track.duration, 10);
      return { track, titleSimilarity, exactTitle, phraseMatch, artistPartial, durationOk };
    })
    .sort((a, b) => b.titleSimilarity - a.titleSimilarity);

  // Stage A2 strict rules (universal, no hardcoded track logic):
  // - Exact title match AND (artist partial match OR duration within 10s)
  // - Phrase match AND artist partial match AND duration within 10s
  // If neither condition met, reject so it falls through to YouTube
  for (const entry of ranked) {
    if (entry.exactTitle && (entry.artistPartial || entry.durationOk)) {
      return entry.track;
    }
    if (entry.phraseMatch && entry.artistPartial && entry.durationOk) {
      return entry.track;
    }
  }
  return null;
}

async function tryJioSaavnAlbumRetry(candidate, cleanTitle, cleanArtist, cleanAlbum, onProviderFailure) {
  if (!cleanAlbum || cleanAlbum === cleanTitle) return null;
  const query = `${cleanTitle} ${cleanAlbum}`.trim();
  if (!query) return null;

  try {
    const matches = await jiosaavn.search(query, 20);
    const match = bestMatchingTrackExtended(matches, candidate, cleanTitle, cleanArtist, cleanAlbum);
    if (match?.audioUrl) return match.audioUrl;
  } catch (error) {
    onProviderFailure('jiosaavn', 'album-retry search', error);
  }
  return null;
}

async function tryJioSaavnTitleOnlyRetry(candidate, cleanTitle, cleanArtist, onProviderFailure) {
  const query = cleanTitle.trim();
  if (!query) return null;

  try {
    const matches = await jiosaavn.search(query, 20);
    const match = bestMatchingTrackRelaxedTitle(matches, candidate, cleanTitle, cleanArtist);
    if (match?.audioUrl) return match.audioUrl;
  } catch (error) {
    onProviderFailure('jiosaavn', 'title-only retry', error);
  }
  return null;
}

async function tryYouTubeHtmlScrape(cleanTitle, cleanArtist, candidate, onProviderFailure) {
  const query = `${cleanTitle} ${cleanArtist} official audio`.trim();
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;

  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(10000),
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });

    if (!response.ok) {
      onProviderFailure('youtube-html', 'YouTube HTML search', `HTTP ${response.status}`);
      return null;
    }

    const html = await response.text();

    // Extract ytInitialData from HTML
    const ytInitialDataMatch = html.match(/var ytInitialData = ({.*?});/s) ||
                               html.match(/window\["ytInitialData"\] = ({.*?});/s);
    if (!ytInitialDataMatch) {
      onProviderFailure('youtube-html', 'YouTube HTML search', 'ytInitialData not found in HTML');
      return null;
    }

    let initialData;
    try {
      initialData = JSON.parse(ytInitialDataMatch[1]);
    } catch (parseError) {
      onProviderFailure('youtube-html', 'YouTube HTML search', `JSON parse failed: ${parseError.message}`);
      return null;
    }

    // Navigate to video items
    const contents = initialData?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents;
    if (!contents) {
      onProviderFailure('youtube-html', 'YouTube HTML search', 'Unexpected HTML structure');
      return null;
    }

    const itemSection = contents.find((c) => c.itemSectionRenderer);
    if (!itemSection?.itemSectionRenderer?.contents) {
      onProviderFailure('youtube-html', 'YouTube HTML search', 'No itemSectionRenderer contents');
      return null;
    }

    const videoItems = itemSection.itemSectionRenderer.contents
      .filter((c) => c.videoRenderer)
      .map((c) => c.videoRenderer)
      .slice(0, 5);

    if (!videoItems.length) {
      onProviderFailure('youtube-html', 'YouTube HTML search', 'No video results found');
      return null;
    }

    const tracks = videoItems.map((item) => {
      const videoId = item.videoId || '';
      const title = item.title?.runs?.[0]?.text || item.title?.simpleText || '';
      const channel = item.longBylineText?.runs?.[0]?.text || item.ownerText?.runs?.[0]?.text || '';
      const titleNamesArtist = containsPhrase(normalizeText(title), normalizeText(cleanArtist));
      const artist = artistsMatch(cleanArtist, channel)
        ? channel
        : titleNamesArtist ? cleanArtist : channel;
      return {
        id: videoId,
        title,
        artist,
        subtitle: channel,
        webpageUrl: videoId ? `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}` : '',
      };
    });

    const match = bestMatchingTrackExtended(tracks, candidate, cleanTitle, cleanArtist, '');
    if (!match?.id) {
      onProviderFailure('youtube-html', 'YouTube HTML search', 'No matching original track after filtering');
      return null;
    }

    return { type: 'youtube', videoId: match.id };
  } catch (error) {
    onProviderFailure('youtube-html', 'YouTube HTML search', error);
    return null;
  }
}

async function tryYouTubeVideoId(cleanTitle, cleanArtist, candidate, onProviderFailure) {
  const searchQuery = `ytsearch5:${cleanTitle} ${cleanArtist} official audio`.trim();

  try {
    const { execFile } = require('node:child_process');
    const { promisify } = require('node:util');
    const execFileAsync = promisify(execFile);
    const binary = process.env.YT_DLP_PATH || 'yt-dlp';

    const { stdout, stderr } = await execFileAsync(binary, [
      '--dump-json',
      '--no-playlist',
      '--flat-playlist',
      searchQuery,
    ], { timeout: 15_000, maxBuffer: 4 * 1024 * 1024 });

    if (stderr && stderr.trim()) {
      onProviderFailure('ytdlp-search', 'YouTube videoId lookup', `stderr: ${stderr.trim().slice(0, 500)}`);
    }

    const entries = stdout.split(/\r?\n/).filter(Boolean).flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });

    if (!entries?.length) return null;

    const tracks = entries.map((entry) => {
      const title = String(entry.title || '');
      const channel = String(entry.channel || entry.uploader || '');
      const titleNamesArtist = containsPhrase(normalizeText(title), normalizeText(cleanArtist));
      const artist = artistsMatch(cleanArtist, channel)
        ? channel
        : titleNamesArtist ? cleanArtist : channel;
      const videoId = String(entry.id || '');
      const webpageUrl = entry.webpage_url
        || (videoId ? `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}` : '');
      return {
        id: videoId,
        title,
        artist,
        subtitle: channel,
        webpageUrl,
      };
    });

    const match = bestMatchingTrackExtended(tracks, candidate, cleanTitle, cleanArtist, '');
    if (!match?.id) return null;

    return { type: 'youtube', videoId: match.id };
  } catch (error) {
    onProviderFailure('ytdlp-search', 'YouTube videoId lookup', error);
    return null;
  }
}

async function tryYouTubeDataApi(cleanTitle, cleanArtist, candidate, onProviderFailure) {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) return null;

  const query = `${cleanTitle} ${cleanArtist} official audio`.trim();
  const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=5&q=${encodeURIComponent(query)}&key=${apiKey}`;

  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) {
      onProviderFailure('youtube-api', 'YouTube Data API search', `HTTP ${response.status}`);
      return null;
    }
    const payload = await response.json();
    const items = payload.items || [];

    const tracks = items.map((item) => {
      const snippet = item.snippet || {};
      const videoId = item.id?.videoId || '';
      const title = snippet.title || '';
      const channel = snippet.channelTitle || '';
      const titleNamesArtist = containsPhrase(normalizeText(title), normalizeText(cleanArtist));
      const artist = artistsMatch(cleanArtist, channel)
        ? channel
        : titleNamesArtist ? cleanArtist : channel;
      return {
        id: videoId,
        title,
        artist,
        subtitle: channel,
        webpageUrl: videoId ? `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}` : '',
      };
    });

    const match = bestMatchingTrackExtended(tracks, candidate, cleanTitle, cleanArtist, '');
    if (!match?.id) return null;

    return { type: 'youtube', videoId: match.id };
  } catch (error) {
    onProviderFailure('youtube-api', 'YouTube Data API search', error);
    return null;
  }
}

async function extendedFallback(candidate, { onProviderFailure = () => {} } = {}) {
  if (!candidate) return null;

  const cleanTitle = cleanTrackTitle(candidate.title);
  const cleanArtist = primaryArtist(candidate.artist || '');
  const cleanAlbum = cleanAlbumTitle(candidate.album);

  // Stage A: Regional album/movie retry on JioSaavn (title + album)
  const albumRetryUrl = await tryJioSaavnAlbumRetry(candidate, cleanTitle, cleanArtist, cleanAlbum, onProviderFailure);
  if (albumRetryUrl) return albumRetryUrl;

  // Stage A2: Relaxed title-only retry for Regional/Folk tracks (Rajasthani, etc.)
  const titleOnlyUrl = await tryJioSaavnTitleOnlyRetry(candidate, cleanTitle, cleanArtist, onProviderFailure);
  if (titleOnlyUrl) return titleOnlyUrl;

  // Stage B: YouTube videoId lookup (no audio extraction)
  // Try YouTube Data API first if key is available
  const youtubeApiResult = await tryYouTubeDataApi(cleanTitle, cleanArtist, candidate, onProviderFailure);
  if (youtubeApiResult) return youtubeApiResult;

  // Then try yt-dlp
  const ytdlpResult = await tryYouTubeVideoId(cleanTitle, cleanArtist, candidate, onProviderFailure);
  if (ytdlpResult) return ytdlpResult;

  // Fallback: YouTube HTML scrape (works on cloud IPs where yt-dlp gets bot-checked)
  const htmlResult = await tryYouTubeHtmlScrape(cleanTitle, cleanArtist, candidate, onProviderFailure);
  if (htmlResult) return htmlResult;

  return null;
}

module.exports = { extendedFallback };