#!/usr/bin/env node
import { Command } from 'commander';
import * as path from 'path';
import { crawl, CrawlerOptions } from './crawler';

const program = new Command();

program
  .name('site-clone')
  .description('將網站完整下載到本地，包含 HTML / CSS / JS / 圖片等資源')
  .version('1.0.0')
  .argument('<url>', '目標網站 URL（例：https://example.com）')
  .option('-o, --output <dir>', '輸出目錄', './output')
  .option('-d, --depth <n>', '最大爬取深度', '3')
  .option('-p, --max-pages <n>', '最多爬取頁面數', '100')
  .option('-c, --concurrency <n>', '並行下載數', '5')
  .option('--external-assets', '也下載外部資源（CDN 等）', false)
  .option('-t, --timeout <ms>', '請求超時（毫秒）', '15000')
  .option('-v, --verbose', '顯示詳細日誌', false)
  .action(async (url: string, options) => {
    // 確認 URL 格式
    try {
      new URL(url);
    } catch {
      console.error(`✗ 無效的 URL: ${url}`);
      process.exit(1);
    }

    const outputDir = path.resolve(options.output);

    const crawlerOptions: CrawlerOptions = {
      url,
      outputDir,
      maxDepth: parseInt(options.depth, 10),
      maxPages: parseInt(options.maxPages, 10),
      concurrency: parseInt(options.concurrency, 10),
      followExternalAssets: options.externalAssets,
      verbose: options.verbose,
      timeout: parseInt(options.timeout, 10),
    };

    console.log(`\n🌐 開始抓取: ${url}`);
    console.log(`📁 輸出目錄: ${outputDir}`);
    console.log(`📄 最大頁面: ${crawlerOptions.maxPages}  深度: ${crawlerOptions.maxDepth}  並行: ${crawlerOptions.concurrency}\n`);

    const startTime = Date.now();

    try {
      const stats = await crawl(crawlerOptions);
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);

      console.log('\n' + '─'.repeat(50));
      console.log(`✅ 抓取完成！耗時 ${elapsed} 秒`);
      console.log(`   頁面：${stats.pagesCrawled}`);
      console.log(`   資源：${stats.assetsDownloaded}`);
      console.log(`   跳過：${stats.skipped}`);
      if (stats.errors.length > 0) {
        console.log(`   錯誤：${stats.errors.length}`);
        if (crawlerOptions.verbose) {
          stats.errors.forEach((e) => console.log(`     - ${e}`));
        }
      }
      console.log(`\n📂 輸出目錄：${outputDir}`);
      console.log('   用瀏覽器直接開啟 index.html 即可使用\n');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`\n✗ 發生錯誤：${msg}`);
      process.exit(1);
    }
  });

program.parse();
