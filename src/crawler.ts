import * as fs from 'fs';
import pLimit from 'p-limit';

import { fetchText, downloadFile } from './downloader';
import { parseHtml, extractCssUrls, rewriteHtmlUrls, rewriteCssUrls } from './parser';
import { urlToFilePath, isSameOrigin, normalizeUrl, ensureDir } from './utils';

export type ProgressCallback = (event: {
  type: 'page' | 'asset' | 'rewrite' | 'error' | 'info';
  message: string;
}) => void;

export interface CrawlerOptions {
  url: string;
  outputDir: string;
  maxDepth: number;
  maxPages: number;
  concurrency: number;
  followExternalAssets: boolean;
  verbose: boolean;
  timeout: number;
  onProgress?: ProgressCallback;
  signal?: AbortSignal;
}

export interface CrawlerStats {
  pagesCrawled: number;
  assetsDownloaded: number;
  errors: string[];
  skipped: number;
}

export async function crawl(options: CrawlerOptions): Promise<CrawlerStats> {
  const { url: startUrl, outputDir, maxDepth, maxPages, concurrency, verbose, timeout, onProgress, signal } = options;

  const stats: CrawlerStats = { pagesCrawled: 0, assetsDownloaded: 0, errors: [], skipped: 0 };

  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

  const limit = pLimit(concurrency);
  const urlMap = new Map<string, string>();
  const assetQueue = new Set<string>();

  const log = (msg: string, type: Parameters<ProgressCallback>[0]['type'] = 'info') => {
    if (verbose) console.log(msg);
    onProgress?.({ type, message: msg });
  };

  const isAborted = () => signal?.aborted ?? false;

  // 第一步：BFS 爬取頁面
  // ① queued Set 防止並行時同一 URL 被推入佇列多次
  // ③ 用串流方式餵 p-limit，不做批次等待（解決 staircase 問題）
  const queued = new Set<string>();
  const rawHtmlMap = new Map<string, string>();
  const pagePromises: Promise<void>[] = [];

  const enqueuePage = (url: string, depth: number) => {
    if (queued.has(url) || isAborted()) return;
    queued.add(url);

    pagePromises.push(
      limit(async () => {
        if (stats.pagesCrawled >= maxPages || isAborted()) return;
        if (!isSameOrigin(url, startUrl)) { stats.skipped++; return; }

        log(`爬取頁面: ${url} (深度 ${depth})`, 'page');

        try {
          const { text: html, contentType } = await fetchText(url, timeout, signal);

          if (!contentType.includes('html')) {
            assetQueue.add(url);
            return;
          }

          stats.pagesCrawled++;
          const filePath = urlToFilePath(url, startUrl, outputDir);
          urlMap.set(url, filePath);
          rawHtmlMap.set(url, html);

          const parsed = parseHtml(html, url);

          parsed.assets.forEach((assetUrl) => {
            if (!urlMap.has(assetUrl) && !assetQueue.has(assetUrl)) {
              if (isSameOrigin(assetUrl, startUrl) || options.followExternalAssets) {
                assetQueue.add(assetUrl);
              }
            }
          });

          // 發現新連結立即加入，不等本批結束
          if (depth < maxDepth) {
            parsed.links.forEach((linkUrl) => {
              const normalized = normalizeUrl(linkUrl);
              if (isSameOrigin(normalized, startUrl)) {
                enqueuePage(normalized, depth + 1);
              }
            });
          }
        } catch (err: unknown) {
          if (isAborted()) return;
          const msg = err instanceof Error ? err.message : String(err);
          stats.errors.push(`[頁面錯誤] ${url}: ${msg}`);
          log(`頁面失敗: ${url} — ${msg}`, 'error');
        }
      })
    );
  };

  enqueuePage(normalizeUrl(startUrl), 0);

  // 逐一 await，pagePromises 在過程中動態增長
  for (let i = 0; i < pagePromises.length; i++) {
    await pagePromises[i];
  }

  if (isAborted()) return stats;

  // 第二步：分配本地路徑並下載資源
  const assetList = Array.from(assetQueue);
  for (const assetUrl of assetList) {
    if (!urlMap.has(assetUrl)) {
      urlMap.set(assetUrl, urlToFilePath(assetUrl, startUrl, outputDir));
    }
  }

  log(`共 ${assetList.length} 個資源待下載`, 'info');

  const cssToProcess: Array<{ url: string; filePath: string }> = [];

  await Promise.all(
    assetList.map((assetUrl) =>
      limit(async () => {
        if (isAborted()) return;
        const filePath = urlMap.get(assetUrl)!;
        try {
          if (/\.css(\?|$)/i.test(assetUrl)) {
            const { text: cssText } = await fetchText(assetUrl, timeout, signal);
            cssToProcess.push({ url: assetUrl, filePath });

            const cssAssets = extractCssUrls(cssText, assetUrl);
            await Promise.all(
              cssAssets.map((cssAsset) =>
                limit(async () => {
                  if (isAborted() || urlMap.has(cssAsset)) return;
                  const cssAssetPath = urlToFilePath(cssAsset, startUrl, outputDir);
                  urlMap.set(cssAsset, cssAssetPath);
                  try {
                    const result = await downloadFile(cssAsset, cssAssetPath, timeout, signal);
                    if (result.success) {
                      stats.assetsDownloaded++;
                    } else {
                      stats.errors.push(`[CSS資源錯誤] ${cssAsset}: ${result.error}`);
                      log(`CSS資源失敗: ${cssAsset} — ${result.error}`, 'error');
                    }
                  } catch (err: unknown) {
                    if (isAborted()) return;
                    const msg = err instanceof Error ? err.message : String(err);
                    stats.errors.push(`[CSS資源錯誤] ${cssAsset}: ${msg}`);
                    log(`CSS資源失敗: ${cssAsset} — ${msg}`, 'error');
                  }
                })
              )
            );

            ensureDir(filePath);
            fs.writeFileSync(filePath, cssText, 'utf-8');
            log(`CSS: ${assetUrl}`, 'asset');
            stats.assetsDownloaded++;
          } else {
            const result = await downloadFile(assetUrl, filePath, timeout, signal);
            if (result.success) {
              log(`資源: ${assetUrl}`, 'asset');
              stats.assetsDownloaded++;
            } else {
              stats.errors.push(`[資源錯誤] ${assetUrl}: ${result.error}`);
              log(`資源失敗: ${assetUrl} — ${result.error}`, 'error');
            }
          }
        } catch (err: unknown) {
          if (isAborted()) return;
          const msg = err instanceof Error ? err.message : String(err);
          stats.errors.push(`[資源錯誤] ${assetUrl}: ${msg}`);
          log(`資源失敗: ${assetUrl} — ${msg}`, 'error');
        }
      })
    )
  );

  if (isAborted()) return stats;

  // 第三步：改寫 CSS
  log('正在改寫 CSS 路徑...', 'rewrite');
  for (const { url: cssUrl, filePath } of cssToProcess) {
    try {
      // ⑤ 移除多餘的 existsSync，直接 try-catch
      const css = rewriteCssUrls(fs.readFileSync(filePath, 'utf-8'), urlMap, filePath, cssUrl);
      fs.writeFileSync(filePath, css, 'utf-8');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      stats.errors.push(`[CSS改寫錯誤] ${cssUrl}: ${msg}`);
    }
  }

  // 第四步：改寫 HTML
  log('正在改寫 HTML 路徑...', 'rewrite');
  for (const [pageUrl, rawHtml] of rawHtmlMap.entries()) {
    const filePath = urlMap.get(pageUrl)!;
    try {
      ensureDir(filePath);
      fs.writeFileSync(filePath, rewriteHtmlUrls(rawHtml, urlMap, filePath, pageUrl), 'utf-8');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      stats.errors.push(`[HTML改寫錯誤] ${pageUrl}: ${msg}`);
    }
  }

  return stats;
}
