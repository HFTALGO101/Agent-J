function stripTags(value) {
  return String(value || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeHtmlEntities(value) {
  return String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function normalizeProvider(provider) {
  const p = String(provider || '').toLowerCase();
  if (p === 'tavily' || p === 'duckduckgo' || p === 'auto') return p;
  return 'auto';
}

function normalizeDuckDuckGoHref(rawHref) {
  if (!rawHref) return '';
  const href = decodeHtmlEntities(rawHref).trim();
  const absolute = href.startsWith('//') ? `https:${href}` : href;
  try {
    const parsed = new URL(absolute, 'https://duckduckgo.com');
    if (parsed.hostname.includes('duckduckgo.com') && parsed.pathname.startsWith('/l/')) {
      const unwrapped = parsed.searchParams.get('uddg');
      return unwrapped || '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

async function tavilySearch(query, numResults = 5) {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) {
    throw new Error('TAVILY_API_KEY is not configured');
  }

  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      max_results: numResults,
      search_depth: 'basic',
      include_answer: false,
      include_raw_content: false,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Tavily error (${res.status}): ${text}`);
  }

  const data = await res.json();
  const results = Array.isArray(data.results) ? data.results : [];
  return results.map((r) => ({
    title: r.title || r.url || 'Untitled',
    url: r.url || '',
    snippet: r.content || '',
    source: 'tavily',
  }));
}

async function duckduckgoSearch(query, numResults = 5) {
  const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&no_redirect=1`;
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`DuckDuckGo error (${res.status}): ${text}`);
  }

  const data = await res.json();
  const results = [];

  if (data?.AbstractURL) {
    results.push({
      title: data.Heading || data.AbstractSource || data.AbstractURL,
      url: data.AbstractURL,
      snippet: data.AbstractText || '',
      source: 'duckduckgo',
    });
  }

  const related = Array.isArray(data?.RelatedTopics) ? data.RelatedTopics : [];
  for (const topic of related) {
    if (results.length >= numResults) break;
    if (topic?.FirstURL && topic?.Text) {
      results.push({
        title: stripTags(topic.Text).slice(0, 120),
        url: normalizeDuckDuckGoHref(topic.FirstURL),
        snippet: stripTags(topic.Text),
        source: 'duckduckgo',
      });
      continue;
    }
    const nested = Array.isArray(topic?.Topics) ? topic.Topics : [];
    for (const entry of nested) {
      if (results.length >= numResults) break;
      if (!entry?.FirstURL || !entry?.Text) continue;
      results.push({
        title: stripTags(entry.Text).slice(0, 120),
        url: normalizeDuckDuckGoHref(entry.FirstURL),
        snippet: stripTags(entry.Text),
        source: 'duckduckgo',
      });
    }
  }

  return results
    .filter((r) => /^https?:\/\//i.test(r.url))
    .slice(0, numResults);
}

async function searchWeb(query, numResults = 5) {
  const provider = normalizeProvider(process.env.WEB_SEARCH_PROVIDER);
  const capped = Math.max(1, Math.min(Number(numResults) || 5, 10));

  if (provider === 'tavily') {
    return tavilySearch(query, capped);
  }
  if (provider === 'duckduckgo') {
    return duckduckgoSearch(query, capped);
  }

  // auto: Tavily first if configured, then DuckDuckGo fallback
  if (process.env.TAVILY_API_KEY) {
    try {
      return await tavilySearch(query, capped);
    } catch (err) {
      console.warn('[search] Tavily failed, falling back to DuckDuckGo:', err.message);
    }
  }
  return duckduckgoSearch(query, capped);
}

export { searchWeb, tavilySearch, duckduckgoSearch };
