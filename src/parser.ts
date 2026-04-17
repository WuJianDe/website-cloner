import * as cheerio from 'cheerio';
import { resolveUrl, getRelativePath } from './utils';

export interface ParsedAssets {
  links: string[];
  assets: string[];
  cssUrls: string[];
  jsUrls: string[];
  imgUrls: string[];
  fontUrls: string[];
  otherUrls: string[];
}

const LAZY_SRC_ATTRS = [
  'data-src', 'data-lazy', 'data-lazy-src', 'data-original',
  'data-url', 'data-image', 'data-img', 'data-delayed-url',
  'data-srcset', 'data-lazy-srcset',
];

const EVENT_ATTRS = [
  'onmouseover', 'onmouseout', 'onmouseenter', 'onmouseleave',
  'onclick', 'onfocus', 'onblur', 'onload',
];

const IMG_EXT_RE = /['"`]([^'"`\s\)]+\.(?:png|jpg|jpeg|gif|webp|svg|bmp|ico|avif))['"`]/gi;

export function parseHtml(html: string, baseUrl: string): ParsedAssets {
  const $ = cheerio.load(html);

  // ✅ 修正：改用 Set 做去重，O(1) 查詢
  const assetSet = new Set<string>();
  const linkSet = new Set<string>();

  const result: ParsedAssets = {
    links: [],
    assets: [],
    cssUrls: [],
    jsUrls: [],
    imgUrls: [],
    fontUrls: [],
    otherUrls: [],
  };

  const addAsset = (url: string | undefined, category: keyof Omit<ParsedAssets, 'links' | 'assets'>): void => {
    if (!url) return;
    const resolved = resolveUrl(baseUrl, url);
    if (!resolved || assetSet.has(resolved)) return;
    assetSet.add(resolved);
    result.assets.push(resolved);
    result[category].push(resolved);
  };

  const addFromCss = (css: string, cssBaseUrl: string): void => {
    extractCssUrls(css, cssBaseUrl).forEach((u) => addAsset(u, 'imgUrls'));
  };

  const addLink = (url: string | undefined): void => {
    if (!url) return;
    const resolved = resolveUrl(baseUrl, url);
    if (!resolved || linkSet.has(resolved)) return;
    linkSet.add(resolved);
    result.links.push(resolved);
  };

  $('link[rel="stylesheet"], link[rel="preload"][as="style"]').each((_, el) => {
    addAsset($(el).attr('href'), 'cssUrls');
  });

  $('script[src]').each((_, el) => {
    addAsset($(el).attr('src'), 'jsUrls');
  });

  $('style').each((_, el) => {
    const css = $(el).text();
    if (css) addFromCss(css, baseUrl);
  });

  $('img').each((_, el) => {
    addAsset($(el).attr('src'), 'imgUrls');
    const srcset = $(el).attr('srcset');
    if (srcset) parseSrcset(srcset).forEach((u) => addAsset(u, 'imgUrls'));

    LAZY_SRC_ATTRS.forEach((attr) => {
      const val = $(el).attr(attr);
      if (!val) return;
      if (attr.includes('srcset')) {
        parseSrcset(val).forEach((u) => addAsset(u, 'imgUrls'));
      } else {
        addAsset(val, 'imgUrls');
      }
    });
  });

  $('source').each((_, el) => {
    addAsset($(el).attr('src'), 'imgUrls');
    const srcset = $(el).attr('srcset');
    if (srcset) parseSrcset(srcset).forEach((u) => addAsset(u, 'imgUrls'));
    LAZY_SRC_ATTRS.forEach((attr) => {
      const val = $(el).attr(attr);
      if (val) addAsset(val, 'imgUrls');
    });
  });

  $('[data-bg], [data-background], [data-background-image]').each((_, el) => {
    ['data-bg', 'data-background', 'data-background-image'].forEach((attr) => {
      addAsset($(el).attr(attr), 'imgUrls');
    });
  });

  $('link[rel="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"], link[rel="manifest"]').each((_, el) => {
    addAsset($(el).attr('href'), 'otherUrls');
  });

  $('link[rel="preload"][as="font"]').each((_, el) => {
    addAsset($(el).attr('href'), 'fontUrls');
  });

  $('a[href]').each((_, el) => {
    const href = $(el).attr('href');
    if (href && !href.startsWith('#') && !href.startsWith('mailto:') && !href.startsWith('tel:') && !href.startsWith('javascript:')) {
      addLink(href);
    }
  });

  $('video source, audio source, video[src], audio[src]').each((_, el) => {
    addAsset($(el).attr('src'), 'otherUrls');
  });

  $('[style]').each((_, el) => {
    addFromCss($(el).attr('style') || '', baseUrl);
  });

  EVENT_ATTRS.forEach((attr) => {
    $(`[${attr}]`).each((_, el) => {
      extractImgUrlsFromScript($(el).attr(attr) || '', baseUrl).forEach((u) => addAsset(u, 'imgUrls'));
    });
  });

  $('script:not([src])').each((_, el) => {
    const code = $(el).text();
    if (code) extractImgUrlsFromScript(code, baseUrl).forEach((u) => addAsset(u, 'imgUrls'));
  });

  return result;
}

function parseSrcset(srcset: string): string[] {
  return srcset.split(',').map((part) => part.trim().split(/\s+/)[0]).filter(Boolean);
}

function extractImgUrlsFromScript(code: string, baseUrl: string): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  const re = new RegExp(IMG_EXT_RE.source, 'gi');
  let match: RegExpExecArray | null;
  while ((match = re.exec(code)) !== null) {
    const raw = match[1];
    if (!raw) continue;
    const resolved = resolveUrl(baseUrl, raw);
    if (resolved && !seen.has(resolved)) {
      seen.add(resolved);
      urls.push(resolved);
    }
  }
  return urls;
}

export function extractCssUrls(css: string, baseUrl: string): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();

  const urlPattern = /url\(\s*(['"]?)([^'")\s]+)\1\s*\)/gi;
  let match: RegExpExecArray | null;
  while ((match = urlPattern.exec(css)) !== null) {
    const rawUrl = match[2];
    if (!rawUrl || rawUrl.startsWith('data:')) continue;
    const resolved = resolveUrl(baseUrl, rawUrl);
    if (resolved && !seen.has(resolved)) {
      seen.add(resolved);
      urls.push(resolved);
    }
  }

  const importPattern = /@import\s+(?:url\(\s*['"]?([^'")]+)['"]?\s*\)|['"]([^'"]+)['"])/gi;
  while ((match = importPattern.exec(css)) !== null) {
    const rawUrl = match[1] || match[2];
    if (!rawUrl) continue;
    const resolved = resolveUrl(baseUrl, rawUrl);
    if (resolved && !seen.has(resolved)) {
      seen.add(resolved);
      urls.push(resolved);
    }
  }

  return urls;
}

export function rewriteHtmlUrls(
  html: string,
  urlMap: Map<string, string>,
  currentFilePath: string,
  baseUrl: string,
): string {
  // ✅ 修正：移除函數內 require()，改用頂部 import 的 getRelativePath
  const $ = cheerio.load(html);

  const toLocal = (rawUrl: string): string | null => {
    const resolved = resolveUrl(baseUrl, rawUrl);
    if (!resolved) return null;
    const localPath = urlMap.get(resolved);
    return localPath ? getRelativePath(currentFilePath, localPath) : null;
  };

  const rewriteAttr = (attr: string, el: ReturnType<typeof $>[number]): void => {
    const val = $(el).attr(attr);
    if (!val) return;
    const local = toLocal(val);
    if (local) $(el).attr(attr, local);
  };

  const rewriteSrcsetAttr = (attr: string, el: ReturnType<typeof $>[number]): void => {
    const srcset = $(el).attr(attr);
    if (!srcset) return;
    const newSrcset = srcset.split(',').map((part) => {
      const parts = part.trim().split(/\s+/);
      if (!parts[0]) return part;
      const local = toLocal(parts[0]);
      if (local) parts[0] = local;
      return parts.join(' ');
    }).join(', ');
    $(el).attr(attr, newSrcset);
  };

  $('link[href]').each((_, el) => rewriteAttr('href', el));
  $('script[src]').each((_, el) => rewriteAttr('src', el));
  $('img[src]').each((_, el) => rewriteAttr('src', el));
  $('img[srcset]').each((_, el) => rewriteSrcsetAttr('srcset', el));
  $('source[src]').each((_, el) => rewriteAttr('src', el));
  $('source[srcset]').each((_, el) => rewriteSrcsetAttr('srcset', el));
  $('video[src], audio[src]').each((_, el) => rewriteAttr('src', el));

  LAZY_SRC_ATTRS.forEach((attr) => {
    $(`[${attr}]`).each((_, el) => {
      if (attr.includes('srcset')) rewriteSrcsetAttr(attr, el);
      else rewriteAttr(attr, el);
    });
  });

  ['data-bg', 'data-background', 'data-background-image'].forEach((attr) => {
    $(`[${attr}]`).each((_, el) => rewriteAttr(attr, el));
  });

  $('a[href]').each((_, el) => {
    const href = $(el).attr('href');
    if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:')) return;
    const local = toLocal(href);
    if (local) $(el).attr('href', local);
  });

  $('[style]').each((_, el) => {
    const style = $(el).attr('style') || '';
    const newStyle = rewriteCssUrls(style, urlMap, currentFilePath, baseUrl);
    if (newStyle !== style) $(el).attr('style', newStyle);
  });

  $('style').each((_, el) => {
    const css = $(el).text();
    if (!css) return;
    const newCss = rewriteCssUrls(css, urlMap, currentFilePath, baseUrl);
    if (newCss !== css) $(el).text(newCss);
  });

  EVENT_ATTRS.forEach((attr) => {
    $(`[${attr}]`).each((_, el) => {
      const code = $(el).attr(attr) || '';
      const newCode = code.replace(new RegExp(IMG_EXT_RE.source, 'gi'), (m, rawUrl) => {
        const resolved = resolveUrl(baseUrl, rawUrl);
        if (!resolved) return m;
        const localPath = urlMap.get(resolved);
        if (!localPath) return m;
        return m.replace(rawUrl, getRelativePath(currentFilePath, localPath));
      });
      if (newCode !== code) $(el).attr(attr, newCode);
    });
  });

  return $.html();
}

export function rewriteCssUrls(
  css: string,
  urlMap: Map<string, string>,
  currentFilePath: string,
  baseUrl: string,
): string {
  // ✅ 修正：移除函數內 require()，改用頂部 import 的 getRelativePath
  css = css.replace(/url\(\s*(['"]?)([^'")\s]+)\1\s*\)/gi, (match, quote, rawUrl) => {
    if (rawUrl.startsWith('data:')) return match;
    const resolved = resolveUrl(baseUrl, rawUrl);
    if (!resolved) return match;
    const localPath = urlMap.get(resolved);
    if (!localPath) return match;
    return `url(${quote}${getRelativePath(currentFilePath, localPath)}${quote})`;
  });

  css = css.replace(/@import\s+(?:url\(\s*['"]?([^'")]+)['"]?\s*\)|['"]([^'"]+)['"])/gi, (match, url1, url2) => {
    const rawUrl = url1 || url2;
    if (!rawUrl) return match;
    const resolved = resolveUrl(baseUrl, rawUrl);
    if (!resolved) return match;
    const localPath = urlMap.get(resolved);
    if (!localPath) return match;
    return `@import "${getRelativePath(currentFilePath, localPath)}"`;
  });

  return css;
}
