import { NextResponse } from 'next/server';
import db from '../../../../lib/db';
import { simplifyNewsWithOllama } from '../../../../lib/localAgent';

function decodeHtmlEntities(str) {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function cleanText(str) {
  if (!str) return '';
  return decodeHtmlEntities(
    str
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]*>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function extractSourceName(urlStr) {
  try {
    const hostname = new URL(urlStr).hostname.replace(/^www\./, '');
    if (hostname.includes('vnexpress')) return 'VnExpress News';
    if (hostname.includes('tuoitre')) return 'Tuổi Trẻ News';
    if (hostname.includes('thanhnien')) return 'Thanh Niên News';
    if (hostname.includes('dantri')) return 'Dân Trí News';
    return hostname;
  } catch {
    return 'Web News';
  }
}

function extractParagraphsFromHtml(html) {
  const pMatches =
    html.match(/<p[^>]*class="[^"]*Normal[^"]*"[^>]*>([\s\S]*?)<\/p>/gi) ||
    html.match(/<article[^>]*>([\s\S]*?)<\/article>/i)?.[1]?.match(/<p[^>]*>([\s\S]*?)<\/p>/gi) ||
    html.match(/<p[^>]*>([\s\S]*?)<\/p>/gi);

  if (!pMatches) return '';
  return pMatches
    .slice(0, 6)
    .map((p) => cleanText(p))
    .filter((txt) => txt.length > 30 && !txt.includes('Ảnh:') && !txt.toLowerCase().includes('cookie'))
    .join(' ');
}

async function googleTranslate(text, from = 'vi', to = 'en') {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${from}&tl=${to}&dt=t&q=${encodeURIComponent(text)}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw new Error('Google Translate API error');
    const json = await res.json();
    if (json && json[0]) {
      return json[0].map((item) => item[0]).join('');
    }
  } catch (err) {
    console.error('Translation failed inside scraper:', err);
  }
  return 'Translation unavailable';
}

function splitSentences(text) {
  const sentenceRegex = /[^.!?\s][^.!?]*(?:[.!?](?!\d)+|$)/g;
  const matches = text.match(sentenceRegex) || [];
  return matches
    .map((s) => s.trim())
    .filter((s) => s.length > 10 && !s.includes('VnExpress') && !s.includes('Ảnh:'));
}

export async function POST(req) {
  await db.connect();
  try {
    const { url, simplify = false, targetLevel = 'Intermediate', model } = await req.json();
    if (!url) {
      return NextResponse.json({ error: 'URL is required' }, { status: 400 });
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(url);
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        throw new Error('Only http/https URLs are supported');
      }
    } catch {
      return NextResponse.json({ error: 'Please provide a valid http/https URL' }, { status: 400 });
    }

    const fetchHeaders = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
    };

    const response = await fetch(parsedUrl.toString(), {
      headers: fetchHeaders,
      signal: AbortSignal.timeout(10000)
    });

    if (!response.ok) {
      return NextResponse.json({ error: `Failed to fetch URL: status ${response.status}` }, { status: 502 });
    }

    const htmlOrXml = await response.text();
    let title = '';
    let bodyText = '';
    let sourceUrl = parsedUrl.toString();
    const isRss =
      url.includes('/rss/') ||
      url.endsWith('.rss') ||
      htmlOrXml.includes('<rss') ||
      htmlOrXml.includes('<feed');

    if (isRss) {
      const itemMatch = htmlOrXml.match(/<item>([\s\S]*?)<\/item>/i);
      if (!itemMatch) {
        return NextResponse.json({ error: 'Could not find any items in the RSS feed' }, { status: 400 });
      }

      const itemContent = itemMatch[1];
      const titleMatch = itemContent.match(/<title>([\s\S]*?)<\/title>/i);
      const descMatch = itemContent.match(/<description>([\s\S]*?)<\/description>/i);
      const linkMatch = itemContent.match(/<link>([\s\S]*?)<\/link>/i);

      title = titleMatch ? cleanText(titleMatch[1]) : 'Vietnamese News Article';
      bodyText = descMatch ? cleanText(descMatch[1]) : '';

      // Follow the RSS article link so we pull full paragraphs instead of a 1-sentence summary
      const articleLink = linkMatch ? cleanText(linkMatch[1]) : '';
      if (articleLink && (articleLink.startsWith('http://') || articleLink.startsWith('https://'))) {
        try {
          const artRes = await fetch(articleLink, {
            headers: fetchHeaders,
            signal: AbortSignal.timeout(10000)
          });
          if (artRes.ok) {
            const artHtml = await artRes.text();
            const fullBody = extractParagraphsFromHtml(artHtml);
            if (fullBody && fullBody.length > bodyText.length) {
              bodyText = fullBody;
              sourceUrl = articleLink;
            }
          }
        } catch (err) {
          console.warn('Could not follow RSS article link, using RSS summary:', err.message);
        }
      }
    } else {
      const titleMatch =
        htmlOrXml.match(/<title>([\s\S]*?)<\/title>/i) ||
        htmlOrXml.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
      title = titleMatch ? cleanText(titleMatch[1]) : 'Scraped Web Article';
      title = title.split(' - ')[0].split(' | ')[0];
      bodyText = extractParagraphsFromHtml(htmlOrXml);
    }

    if (!bodyText) {
      return NextResponse.json({ error: 'Failed to extract text content from the page' }, { status: 400 });
    }

    const sourceName = extractSourceName(sourceUrl);
    let finalTitle = `${title} (News)`;
    let finalLevel = 'Advanced';
    let sentences = [];
    let engine = 'google';

    // Optional local LLM simplification & grading
    if (simplify) {
      const simplified = await simplifyNewsWithOllama({
        title,
        bodyText: bodyText.slice(0, 2200),
        targetLevel,
        model
      });
      if (simplified) {
        finalTitle = simplified.data.title || `${title} (${targetLevel})`;
        finalLevel = targetLevel;
        sentences = simplified.data.sentences;
        engine = 'ollama';

        if (Array.isArray(simplified.data.vocab)) {
          for (const item of simplified.data.vocab) {
            if (!item?.word || !item?.definition) continue;
            try {
              const matched = sentences.find((s) =>
                (s.text || '').toLowerCase().includes(item.word.toLowerCase())
              );
              await db.createFlashcard({
                word: String(item.word).trim(),
                definition: item.pronunciation
                  ? `${item.definition} (${item.pronunciation})`
                  : item.definition,
                category: 'Context',
                example: matched ? matched.text : '',
                translation: matched ? matched.translation : ''
              });
            } catch {
              // Ignore duplicate cards
            }
          }
        }
      }
    }

    if (sentences.length === 0) {
      const rawSentences = splitSentences(bodyText).slice(0, 6);
      if (rawSentences.length === 0) {
        return NextResponse.json({ error: 'No readable sentences found in the content' }, { status: 400 });
      }
      for (const textItem of rawSentences) {
        const translation = await googleTranslate(textItem);
        sentences.push({ text: textItem, translation });
      }
    }

    const savedArticle = await db.createArticle({
      title: finalTitle,
      level: finalLevel,
      sentences,
      source: engine === 'ollama' ? `${sourceName} (Simplified)` : sourceName
    });

    const plainArticle = JSON.parse(JSON.stringify(savedArticle));
    return NextResponse.json({
      ...plainArticle,
      id: plainArticle.id || plainArticle._id,
      engine
    });
  } catch (err) {
    console.error('Error scraping news:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
