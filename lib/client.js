/**
 * dsh-zlibrary — browser half.
 *
 * Registers the left-rail icon (`sidebar.panellist`) and the center panel
 * (`main`), and drives everything through the host route family
 * `api/dsh-zlibrary` (document-relative on purpose: the shell serves the GUI
 * with `<base href="./">`).
 */
window.__ModuleLoader__.load({
  id: 'dsh-zlibrary',
  factory: (require) => {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useRef, useCallback } = React;

    const NS = 'dsh-zlibrary';
    const PANEL_ID = 'zlibrary';
    const API = 'api/dsh-zlibrary';
    const ORDER = 40;

    const zh = {
      'entry.label': 'Z-Library',
      'panel.title': 'Z-Library 书库',
      'panel.close': '关闭面板',
      'panel.refresh': '刷新',
      'tab.search': '搜索',
      'tab.book': '书籍',
      'tab.account': '账号',
      'tab.mirrors': '镜像',
      'tab.settings': '设置',
      'search.placeholder': '书名、作者、ISBN…',
      'search.submit': '搜索',
      'search.lang': '语言',
      'search.ext': '格式',
      'search.any': '不限',
      'search.sort': '排序',
      'search.sort.relevance': '相关度',
      'search.sort.year': '年份',
      'search.sort.size': '文件大小',
      'search.results': '{n} 条结果 · {host} · {ms}ms',
      'search.empty': '没有找到匹配的书籍。',
      'search.start': '输入关键词开始搜索。',
      'search.more': '下一页',
      'search.parser': '解析方式：{parser}',
      'book.download': '下载',
      'book.open': '在浏览器打开',
      'book.back': '返回列表',
      'book.desc': '简介',
      'book.noDesc': '（无简介）',
      'book.loadFail': '读取书籍信息失败：{error}',
      'meta.author': '作者',
      'meta.publisher': '出版社',
      'meta.year': '年份',
      'meta.language': '语言',
      'meta.pages': '页数',
      'meta.isbn': 'ISBN',
      'meta.size': '大小',
      'meta.format': '格式',
      'meta.series': '丛书',
      'meta.category': '分类',
      'meta.rating': '评分',
      'meta.mirror': '来源镜像',
      'account.signIn': '登录 Z-Library',
      'account.email': '邮箱',
      'account.password': '密码',
      'account.submit': '登录',
      'account.signedIn': '当前账号',
      'account.logout': '退出登录',
      'account.switch': '切换到此账号',
      'account.forget': '移除账号',
      'account.accounts': '已保存的会话',
      'account.noAccounts': '还没有保存的账号。登录后会话会保存在本机，可随时切换。',
      'account.quota': '下载额度',
      'account.current': '当前账号',
      'account.quotaNone': '额度未知',
      'account.quotaRefresh': '刷新额度',
      'account.quotaSource': '额度来源：{source}',
      'account.source.api': '服务器 API',
      'account.source.server': '页面解析',
      'account.source.local': '本机计数',
      'account.source.anonymous': '未登录',
      'account.source.none': '未知',
      'account.hint': '账号密码只用于向镜像站登录换取会话 Cookie，密码不会写入磁盘；保存的是 Cookie 本身。',
      'mirrors.title': '镜像站点',
      'mirrors.checkAll': '检测全部并自动切换',
      'mirrors.add': '添加镜像',
      'mirrors.addPlaceholder': '例如 z-library.sk',
      'mirrors.use': '使用',
      'mirrors.active': '当前使用',
      'mirrors.remove': '移除',
      'mirrors.ok': '可用',
      'mirrors.down': '不可用',
      'mirrors.unknown': '未检测',
      'mirrors.latency': '{ms}ms',
      'mirrors.hint': '检测会依次请求每个站点首页；被封或返回人机验证页的站点会标记为不可用，并自动切到最快可用的一个。',
      'settings.downloadDir': '下载目录',
      'settings.browse': '选择目录…',
      'settings.proxy': '代理（可选）',
      'settings.proxyPlaceholder': 'http://127.0.0.1:7890 或 socks5://127.0.0.1:1080',
      'settings.timeout': '请求超时（毫秒）',
      'settings.save': '保存设置',
      'settings.saved': '设置已保存',
      'settings.history': '下载记录',
      'settings.noHistory': '还没有下载记录。',
      'settings.openFile': '打开文件',
      'dl.start': '开始下载',
      'dl.running': '下载中',
      'dl.done': '已完成',
      'dl.failed': '失败',
      'dl.bytes': '{bytes} / {total}',
      'dl.none': '没有正在进行的下载。',
      'dl.clear': '清空记录',
      'common.close': '关闭',
      'common.retry': '重试',
      'common.copy': '复制',
      'common.copied': '已复制',
      'common.loading': '加载中…',
      'source.zlibrary': 'Z-Library',
      'source.treasure': '电子书宝库',
      'source.treasureShort': '宝库',
      'source.annas': "安娜的档案",
      'source.annasShort': "安娜档案",
      'catalog.books': '{n} 本',
      'catalog.updated': '更新于 {time}',
      'catalog.refresh': '刷新索引',
      'catalog.refreshing': '正在下载索引…',
      'catalog.refreshed': '索引已更新：{n} 本',
      'catalog.open': '打开下载页',
      'catalog.copyLink': '复制链接',
      'catalog.category': '分类',
      'catalog.allCategories': '全部分类',
      'catalog.format': '格式',
      'catalog.total': '共 {n} 本 · 第 {page} 页',
      'catalog.empty': '没有匹配的书籍，换个关键词试试。',
      'catalog.start': '输入关键词，或直接按分类浏览。',
      'catalog.needIndex': '索引还没下载好，点「刷新索引」重试。',
      'catalog.hint': '电子书下载宝库（GitHub Pages）收录 2.4 万本中文电子书：索引下载到本机后按书名/作者/分类本地搜索，不经过任何镜像；每本书对应一个城通网盘分享页，提取密码已含在链接里。',
      'annas.apiKey': '会员密钥',
      'annas.apiKeyPlaceholder': '在 annas-archive.sh 账号页获取',
      'annas.email': '邮箱',
      'annas.password': '密码',
      'annas.signIn': '登录',
      'annas.forget': '移除凭据',
      'annas.keyConfigured': '已配置会员密钥',
      'annas.emailConfigured': '已配置邮箱密码',
      'annas.apiMode': '会员模式（使用 API）',
      'annas.scrapeMode': '匿名模式（网页抓取）',
      'annas.modeHint': '配置会员密钥可走 API，否则仅支持匿名搜索（受 Cloudflare 限制）',
      'annas.hint': '安娜的档案聚合了 Z-Library、LibGen、Sci-Hub 等资源。会员密钥可享快速 API 搜索与直接下载链接；匿名模式通过网页抓取，受 Cloudflare 挑战限制，可能不稳定。',
      'error.generic': '{error}',
    };

    const en = {
      'entry.label': 'Z-Library',
      'panel.title': 'Z-Library shelf',
      'panel.close': 'Close panel',
      'panel.refresh': 'Refresh',
      'tab.search': 'Search',
      'tab.book': 'Book',
      'tab.account': 'Account',
      'tab.mirrors': 'Mirrors',
      'tab.settings': 'Settings',
      'search.placeholder': 'Title, author, ISBN…',
      'search.submit': 'Search',
      'search.lang': 'Language',
      'search.ext': 'Format',
      'search.any': 'Any',
      'search.sort': 'Sort',
      'search.sort.relevance': 'Relevance',
      'search.sort.year': 'Year',
      'search.sort.size': 'File size',
      'search.results': '{n} results · {host} · {ms}ms',
      'search.empty': 'No books matched.',
      'search.start': 'Type a keyword to search.',
      'search.more': 'Next page',
      'search.parser': 'Parsed via: {parser}',
      'book.download': 'Download',
      'book.open': 'Open in browser',
      'book.back': 'Back to results',
      'book.desc': 'Description',
      'book.noDesc': '(no description)',
      'book.loadFail': 'Failed to read the book record: {error}',
      'meta.author': 'Author',
      'meta.publisher': 'Publisher',
      'meta.year': 'Year',
      'meta.language': 'Language',
      'meta.pages': 'Pages',
      'meta.isbn': 'ISBN',
      'meta.size': 'Size',
      'meta.format': 'Format',
      'meta.series': 'Series',
      'meta.category': 'Category',
      'meta.rating': 'Rating',
      'meta.mirror': 'Mirror',
      'account.signIn': 'Sign in to Z-Library',
      'account.email': 'Email',
      'account.password': 'Password',
      'account.submit': 'Sign in',
      'account.signedIn': 'Current account',
      'account.logout': 'Sign out',
      'account.switch': 'Switch to this account',
      'account.forget': 'Remove account',
      'account.accounts': 'Saved sessions',
      'account.noAccounts': 'No saved account yet. Signing in stores the session on this machine so you can switch later.',
      'account.quota': 'Download quota',
      'account.current': 'current',
      'account.quotaNone': 'Quota unknown',
      'account.quotaRefresh': 'Refresh quota',
      'account.quotaSource': 'Quota source: {source}',
      'account.source.api': 'server API',
      'account.source.server': 'page text',
      'account.source.local': 'local counter',
      'account.source.anonymous': 'anonymous',
      'account.source.none': 'unknown',
      'account.hint': 'The password is only sent to the mirror to exchange it for session cookies; it is never written to disk. The stored value is the cookie itself.',
      'mirrors.title': 'Mirror sites',
      'mirrors.checkAll': 'Check all and switch',
      'mirrors.add': 'Add mirror',
      'mirrors.addPlaceholder': 'e.g. z-library.sk',
      'mirrors.use': 'Use',
      'mirrors.active': 'In use',
      'mirrors.remove': 'Remove',
      'mirrors.ok': 'reachable',
      'mirrors.down': 'unreachable',
      'mirrors.unknown': 'unchecked',
      'mirrors.latency': '{ms}ms',
      'mirrors.hint': 'The check requests each site homepage in turn; blocked or challenge answers are marked unreachable and the fastest working mirror becomes active.',
      'settings.downloadDir': 'Download folder',
      'settings.browse': 'Pick folder…',
      'settings.proxy': 'Proxy (optional)',
      'settings.proxyPlaceholder': 'http://127.0.0.1:7890 or socks5://127.0.0.1:1080',
      'settings.timeout': 'Request timeout (ms)',
      'settings.save': 'Save settings',
      'settings.saved': 'Settings saved',
      'settings.history': 'Download history',
      'settings.noHistory': 'No downloads yet.',
      'settings.openFile': 'Open file',
      'dl.start': 'Download',
      'dl.running': 'downloading',
      'dl.done': 'done',
      'dl.failed': 'failed',
      'dl.bytes': '{bytes} / {total}',
      'dl.none': 'No download in progress.',
      'dl.clear': 'Clear history',
      'common.close': 'Close',
      'common.retry': 'Retry',
      'common.copy': 'Copy',
      'common.copied': 'Copied',
      'common.loading': 'Loading…',
      'source.zlibrary': 'Z-Library',
      'source.treasure': 'Ebook Treasure Chest',
      'source.treasureShort': 'Treasure Chest',
      'catalog.books': '{n} books',
      'catalog.updated': 'updated {time}',
      'catalog.refresh': 'Refresh index',
      'catalog.refreshing': 'Downloading the index…',
      'catalog.refreshed': 'Index updated: {n} books',
      'catalog.open': 'Open download page',
      'catalog.copyLink': 'Copy link',
      'catalog.category': 'Category',
      'catalog.allCategories': 'All categories',
      'catalog.format': 'Format',
      'catalog.total': '{n} books · page {page}',
      'catalog.empty': 'Nothing matched that. Try another keyword.',
      'catalog.start': 'Type a keyword, or browse by category.',
      'catalog.needIndex': 'The index has not been downloaded yet. Press “Refresh index”.',
      'catalog.hint': 'The Ebook Treasure Chest (a GitHub Pages site) lists 24k Chinese ebooks. The index is downloaded once and searched locally, with no mirror involved; each book points at a ctfile share page whose passcode is already in the link.',
      'error.generic': '{error}',
    };

    /** Filled in by apply(); the components call tt() directly. */
    let translate = (key) => key;
    function tt(key, vars) {
      let text = '';
      try {
        text = translate(key);
      } catch {
        text = key;
      }
      if (typeof text !== 'string' || text === '') text = key;
      if (vars) for (const [k, v] of Object.entries(vars)) text = text.split(`{${k}}`).join(String(v));
      return text;
    }

    /* ---------------- transport ---------------- */

    /**
     * Talk to the host half. The second argument is the JSON payload: passing
     * one makes this a POST, passing nothing makes it a GET. Every POST route
     * rejects GET with 405, so the payload must never be confused with options.
     */
    async function request(path, payload) {
      const init = { method: payload === undefined ? 'GET' : 'POST', headers: {} };
      if (payload !== undefined) {
        init.headers['content-type'] = 'application/json';
        init.body = JSON.stringify(payload);
      }
      const response = await fetch(`${API}/${path}`, init);
      let body;
      try {
        body = await response.json();
      } catch {
        body = undefined;
      }
      if (!response.ok) {
        throw new Error(typeof body?.error === 'string' ? body.error : `HTTP ${response.status}`);
      }
      return body ?? {};
    }

    function formatBytes(value) {
      const n = Number(value ?? 0);
      if (!Number.isFinite(n) || n <= 0) return '0 B';
      const units = ['B', 'KB', 'MB', 'GB'];
      let i = 0;
      let v = n;
      while (v >= 1024 && i < units.length - 1) {
        v /= 1024;
        i += 1;
      }
      return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
    }

    function relativePath(url) {
      return String(url ?? '').replace(/^\//, '');
    }

    /* ---------------- styling ---------------- */

    const CSS = `
.zl-root{display:flex;flex-direction:column;height:100%;min-height:0;background:var(--dsw-alias-bg-base,#14161b);color:var(--dsw-alias-label-primary,#e8eaef);font-size:13px;line-height:1.5;font-family:inherit}
.zl-head{display:flex;align-items:center;gap:10px;padding:10px 14px;border-bottom:1px solid var(--dsw-alias-border-l1,#262a33);background:var(--dsw-alias-bg-layer-1,#191c22);flex:0 0 auto}
.zl-head h1{font-size:14px;font-weight:600;margin:0;white-space:nowrap}
.zl-head .zl-spacer{flex:1 1 auto;min-width:0}
.zl-chip{display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1,#2b303a);background:var(--dsw-alias-bg-layer-2,#20242c);font-size:11.5px;white-space:nowrap;max-width:260px;overflow:hidden;text-overflow:ellipsis}
.zl-dot{width:7px;height:7px;border-radius:50%;flex:0 0 auto}
.zl-dot.on{background:var(--dsw-alias-state-success-primary,#2fbf71)}
.zl-dot.off{background:var(--dsw-alias-state-error-primary,#e5484d)}
.zl-dot.wait{background:var(--dsw-alias-state-warn-primary,#f5a524)}
.zl-tabs{display:flex;gap:2px;padding:6px 12px 0;border-bottom:1px solid var(--dsw-alias-border-l1,#262a33);background:var(--dsw-alias-bg-layer-1,#191c22);flex:0 0 auto;overflow-x:auto}
.zl-tab{padding:7px 12px;border:1px solid transparent;border-bottom:none;border-radius:8px 8px 0 0;background:transparent;color:var(--dsw-alias-label-secondary,#9aa1ad);cursor:pointer;font-size:12.5px;white-space:nowrap}
.zl-tab:hover{color:var(--dsw-alias-label-primary,#e8eaef);background:var(--dsw-alias-bg-layer-2,#20242c)}
.zl-tab.on{color:var(--dsw-alias-label-primary,#e8eaef);background:var(--dsw-alias-bg-base,#14161b);border-color:var(--dsw-alias-border-l1,#262a33);font-weight:600}
.zl-body{flex:1 1 auto;min-height:0;overflow:auto;padding:14px}
.zl-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.zl-input,.zl-select{background:var(--dsw-alias-bg-layer-2,#20242c);border:1px solid var(--dsw-alias-border-l2,#333a45);color:inherit;border-radius:8px;padding:7px 10px;font-size:12.5px;font-family:inherit;outline:none;min-width:0}
.zl-input:focus,.zl-select:focus{border-color:var(--dsw-alias-brand-primary,#8b5cf6)}
.zl-input.grow{flex:1 1 240px}
.zl-btn{border:1px solid var(--dsw-alias-border-l2,#333a45);background:var(--dsw-alias-bg-layer-2,#20242c);color:inherit;border-radius:8px;padding:7px 12px;font-size:12.5px;cursor:pointer;white-space:nowrap;font-family:inherit}
.zl-btn:hover:not(:disabled){border-color:var(--dsw-alias-brand-primary,#8b5cf6)}
.zl-btn:disabled{opacity:.5;cursor:default}
.zl-btn.primary{background:var(--dsw-alias-brand-primary,#7c3aed);border-color:transparent;color:#fff;font-weight:600}
.zl-btn.ghost{background:transparent}
.zl-btn.danger:hover:not(:disabled){border-color:var(--dsw-alias-state-error-primary,#e5484d);color:var(--dsw-alias-state-error-primary,#e5484d)}
.zl-btn.sm{padding:4px 9px;font-size:11.5px}
.zl-note{color:var(--dsw-alias-label-secondary,#9aa1ad);font-size:11.5px;margin:6px 0 0}
.zl-error{border:1px solid var(--dsw-alias-state-error-primary,#e5484d);background:rgba(229,72,77,.1);color:var(--dsw-alias-state-error-primary,#e5484d);border-radius:8px;padding:8px 10px;margin:8px 0;font-size:12px;word-break:break-word}
.zl-ok{border:1px solid var(--dsw-alias-state-success-primary,#2fbf71);background:rgba(47,191,113,.1);color:var(--dsw-alias-state-success-primary,#2fbf71);border-radius:8px;padding:8px 10px;margin:8px 0;font-size:12px}
.zl-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:10px;margin-top:12px}
.zl-card{display:flex;gap:10px;padding:10px;border:1px solid var(--dsw-alias-border-l1,#262a33);border-radius:10px;background:var(--dsw-alias-bg-layer-1,#191c22);min-width:0}
.zl-card:hover{border-color:var(--dsw-alias-border-l2,#3a4150)}
.zl-cover{width:78px;height:110px;border-radius:6px;object-fit:cover;background:var(--dsw-alias-bg-layer-2,#20242c);flex:0 0 auto;border:1px solid var(--dsw-alias-border-l1,#262a33)}
.zl-cover-fallback{width:78px;height:110px;border-radius:6px;flex:0 0 auto;display:flex;align-items:center;justify-content:center;background:linear-gradient(150deg,#3b2f63,#1d2430);color:#cbb8ff;font-size:26px;font-weight:700;border:1px solid var(--dsw-alias-border-l1,#262a33)}
.zl-card-main{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:4px}
.zl-title{font-size:13px;font-weight:600;margin:0;color:inherit;text-align:left;background:none;border:none;padding:0;cursor:pointer;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;line-height:1.35}
.zl-title:hover{color:var(--dsw-alias-brand-primary,#a78bfa)}
.zl-author{color:var(--dsw-alias-label-secondary,#9aa1ad);font-size:12px}
.zl-meta{display:flex;gap:6px;flex-wrap:wrap;margin-top:auto}
.zl-tag{font-size:10.5px;padding:2px 6px;border-radius:5px;background:var(--dsw-alias-bg-layer-2,#20242c);border:1px solid var(--dsw-alias-border-l1,#262a33);color:var(--dsw-alias-label-secondary,#9aa1ad);text-transform:uppercase}
.zl-detail{display:flex;gap:18px;flex-wrap:wrap;align-items:flex-start}
.zl-detail-cover{width:170px;height:240px;border-radius:8px;object-fit:cover;background:var(--dsw-alias-bg-layer-2,#20242c);border:1px solid var(--dsw-alias-border-l1,#262a33);flex:0 0 auto}
.zl-detail-main{flex:1 1 320px;min-width:260px}
.zl-detail h2{font-size:17px;margin:0 0 4px}
.zl-table{width:100%;border-collapse:collapse;margin:10px 0}
.zl-table td{padding:5px 8px;border-bottom:1px solid var(--dsw-alias-border-l1,#262a33);vertical-align:top;font-size:12.5px}
.zl-table td:first-child{color:var(--dsw-alias-label-secondary,#9aa1ad);width:110px;white-space:nowrap}
.zl-desc{white-space:pre-wrap;color:var(--dsw-alias-label-secondary,#b8bfca);font-size:12.5px;background:var(--dsw-alias-bg-layer-1,#191c22);border:1px solid var(--dsw-alias-border-l1,#262a33);border-radius:8px;padding:10px;margin-top:12px;max-height:260px;overflow:auto}
.zl-section{border:1px solid var(--dsw-alias-border-l1,#262a33);border-radius:10px;background:var(--dsw-alias-bg-layer-1,#191c22);padding:12px;margin-bottom:12px}
.zl-section > h3{margin:0 0 8px;font-size:13px}
.zl-field{display:flex;flex-direction:column;gap:4px;margin-bottom:10px}
.zl-field > label{font-size:11.5px;color:var(--dsw-alias-label-secondary,#9aa1ad)}
.zl-quota{margin-top:6px}
.zl-bar{height:7px;border-radius:999px;background:var(--dsw-alias-bg-layer-2,#262b34);overflow:hidden;border:1px solid var(--dsw-alias-border-l1,#262a33)}
.zl-bar > i{display:block;height:100%;background:var(--dsw-alias-brand-primary,#8b5cf6);transition:width .3s}
.zl-bar.warn > i{background:var(--dsw-alias-state-warn-primary,#f5a524)}
.zl-bar.bad > i{background:var(--dsw-alias-state-error-primary,#e5484d)}
.zl-list{display:flex;flex-direction:column;gap:6px}
.zl-item{display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l1,#262a33);border-radius:8px;background:var(--dsw-alias-bg-layer-2,#1d2129);min-width:0}
.zl-item .zl-main{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zl-item .zl-sub{font-size:11px;color:var(--dsw-alias-label-secondary,#9aa1ad)}
.zl-foot{flex:0 0 auto;border-top:1px solid var(--dsw-alias-border-l1,#262a33);background:var(--dsw-alias-bg-layer-1,#191c22);padding:8px 14px;display:flex;flex-direction:column;gap:6px;max-height:38%;overflow:auto}
.zl-dl{display:flex;align-items:center;gap:10px;font-size:12px}
.zl-dl .zl-bar{flex:1 1 auto;min-width:60px}
.zl-icon-btn{background:transparent;border:none;color:var(--dsw-alias-label-secondary,#9aa1ad);cursor:pointer;padding:4px;border-radius:6px;display:inline-flex;line-height:0}
.zl-icon-btn:hover{color:var(--dsw-alias-label-primary,#e8eaef);background:var(--dsw-alias-bg-layer-2,#20242c)}
.zl-empty{color:var(--dsw-alias-label-secondary,#9aa1ad);padding:24px 4px;text-align:center}
.zl-spin{display:inline-block;width:12px;height:12px;border:2px solid var(--dsw-alias-border-l2,#3a4150);border-top-color:var(--dsw-alias-brand-primary,#8b5cf6);border-radius:50%;animation:zl-spin .8s linear infinite}
@keyframes zl-spin{to{transform:rotate(360deg)}}
.zl-searchpane{display:flex;flex-direction:column;gap:10px}
.zl-seg{display:inline-flex;padding:2px;gap:2px;border:1px solid var(--dsw-alias-border-l1,#262a33);border-radius:9px;background:var(--dsw-alias-bg-layer-1,#191c22);align-self:flex-start;max-width:100%;overflow:hidden}
.zl-seg-btn{padding:5px 12px;border:none;border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary,#9aa1ad);font-size:12px;cursor:pointer;font-family:inherit;white-space:nowrap}
.zl-seg-btn:hover{color:var(--dsw-alias-label-primary,#e8eaef)}
.zl-seg-btn.on{background:var(--dsw-alias-brand-primary,#7c3aed);color:#fff;font-weight:600}
.zl-indexline{display:flex;align-items:center;gap:8px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l1,#262a33);border-radius:8px;background:var(--dsw-alias-bg-layer-1,#191c22);font-size:11.5px;flex-wrap:wrap}
.zl-book-row{align-items:flex-start;flex-wrap:wrap}
.zl-book-row .zl-main{white-space:normal;overflow:visible;text-overflow:clip}
.zl-book-row .zl-title{cursor:default;display:block;overflow:visible;-webkit-line-clamp:unset}
.zl-book-row .zl-title:hover{color:inherit}
.zl-note.warn{color:var(--dsw-alias-state-warn-primary,#f5a524)}
.zl-indexline .zl-spacer{flex:1 1 auto;min-width:0}
`;

    let cssMounted = false;
    function mountCss() {
      if (cssMounted || typeof document === 'undefined') return;
      cssMounted = true;
      const tag = document.createElement('style');
      tag.dataset.plugin = 'dsh-zlibrary';
      tag.textContent = CSS;
      document.head.appendChild(tag);
    }

    /* ---------------- pieces ---------------- */

    function PanelIcon({ size = 20, active = false }) {
      const edge = typeof size === 'number' && size > 0 ? size : 20;
      return h(
        'svg',
        {
          width: edge,
          height: edge,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.7,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          style: { opacity: active ? 1 : 0.82 },
          'aria-hidden': 'true',
        },
        h('path', { d: 'M4 5.5A1.5 1.5 0 0 1 5.5 4H9a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2H5.5A1.5 1.5 0 0 1 4 14.5z' }),
        h('path', { d: 'M20 5.5A1.5 1.5 0 0 0 18.5 4H15a2 2 0 0 0-2 2v12a2 2 0 0 1 2-2h3.5a1.5 1.5 0 0 0 1.5-1.5z' }),
      );
    }

    function Cover({ src, title, className, style }) {
      const [broken, setBroken] = useState(!src);
      useEffect(() => setBroken(!src), [src]);
      if (broken) {
        const letter = String(title ?? '?').trim().charAt(0).toUpperCase() || 'Z';
        return h('div', { className: `${className ?? ''} zl-cover-fallback`, style }, letter);
      }
      return h('img', {
        className,
        style,
        src: relativePath(src),
        alt: String(title ?? ''),
        loading: 'lazy',
        onError: () => setBroken(true),
      });
    }

    function Meta({ book }) {
      const tags = [book.extension, book.filesize, book.year, book.language].filter(Boolean);
      return h(
        'div',
        { className: 'zl-meta' },
        tags.map((tag, i) => h('span', { className: 'zl-tag', key: `${book.id}-${i}` }, tag)),
      );
    }

    function Field({ label, children }) {
      return h('div', { className: 'zl-field' }, label ? h('label', null, label) : null, children);
    }

    /* ---------------- views ---------------- */

    function SearchView({ state, results, busy, error, notice, onSearch, onOpen, onDownload, onMore, setLang, setExt, setSort, filters, setQuery }) {
      const [local, setLocal] = useState(filters.query);
      useEffect(() => setLocal(filters.query), [filters.query]);
      const submit = (event) => {
        event?.preventDefault?.();
        onSearch(local.trim());
      };
      return h(
        'div',
        null,
        h(
          'form',
          { className: 'zl-row', onSubmit: submit },
          h('input', {
            className: 'zl-input grow',
            value: local,
            placeholder: tt('search.placeholder'),
            onChange: (e) => setLocal(e.target.value),
          }),
          h(
            'select',
            {
              className: 'zl-select',
              value: filters.lang,
              onChange: (e) => setLang(e.target.value),
              title: tt('search.lang'),
            },
            h('option', { value: '' }, tt('search.any')),
            ...['english', 'chinese', 'russian', 'spanish', 'french', 'german', 'japanese'].map((l) => h('option', { value: l, key: l }, l)),
          ),
          h(
            'select',
            { className: 'zl-select', value: filters.ext, onChange: (e) => setExt(e.target.value), title: tt('search.ext') },
            h('option', { value: '' }, tt('search.any')),
            ...['pdf', 'epub', 'mobi', 'azw3', 'djvu', 'fb2', 'txt'].map((x) => h('option', { value: x, key: x }, x.toUpperCase())),
          ),
          h(
            'select',
            { className: 'zl-select', value: filters.sort, onChange: (e) => setSort(e.target.value), title: tt('search.sort') },
            h('option', { value: '' }, tt('search.sort.relevance')),
            h('option', { value: 'year' }, tt('search.sort.year')),
            h('option', { value: 'filesize' }, tt('search.sort.size')),
          ),
          h('button', { className: 'zl-btn primary', type: 'submit', disabled: busy === 'search' || !local.trim() }, busy === 'search' ? h('span', { className: 'zl-spin' }) : tt('search.submit')),
        ),
        error ? h('div', { className: 'zl-error' }, error) : null,
        notice ? h('div', { className: 'zl-ok' }, notice) : null,
        results
          ? h(
              'div',
              null,
              h(
                'div',
                { className: 'zl-row', style: { marginTop: 10, gap: 12 } },
                h('span', { className: 'zl-note' }, tt('search.results', { n: results.count, host: results.host, ms: results.ms })),
                h('span', { className: 'zl-note' }, tt('search.parser', { parser: results.parser })),
                results.hasMore
                  ? h(
                      'button',
                      {
                        className: 'zl-btn sm ghost',
                        disabled: busy === 'search',
                        onClick: onMore,
                      },
                      tt('search.more'),
                    )
                  : null,
              ),
              results.count === 0
                ? h('div', { className: 'zl-empty' }, tt('search.empty'))
                : h(
                    'div',
                    { className: 'zl-grid' },
                    results.books.map((book) =>
                      h(
                        'div',
                        { className: 'zl-card', key: book.id },
                        h(Cover, { src: book.coverUrl || book.cover, title: book.title, className: 'zl-cover' }),
                        h(
                          'div',
                          { className: 'zl-card-main' },
                          h('button', { className: 'zl-title', type: 'button', onClick: () => onOpen(book) }, book.title || '(untitled)'),
                          book.author ? h('div', { className: 'zl-author' }, book.author) : null,
                          h(Meta, { book }),
                          h(
                            'div',
                            { className: 'zl-row', style: { marginTop: 6 } },
                            h('button', { className: 'zl-btn sm', type: 'button', onClick: () => onOpen(book) }, tt('tab.book')),
                            h(
                              'button',
                              {
                                className: 'zl-btn sm primary',
                                type: 'button',
                                onClick: () => onDownload(book),
                                disabled: !state.account?.hasSession,
                                title: state.account?.hasSession ? '' : tt('account.signIn'),
                              },
                              tt('book.download'),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
            )
          : h('div', { className: 'zl-empty' }, tt('search.start')),
      );
    }

    /** The search tab serves two very different sources; this is the switch. */
    function SourceSwitch({ source, onChange }) {
      const options = [
        ['zlibrary', tt('source.zlibrary')],
        ['treasure', tt('source.treasure')],
        ['annas', tt('source.annas')],
      ];
      return h(
        'div',
        { className: 'zl-seg', role: 'tablist' },
        options.map(([key, label]) =>
          h(
            'button',
            {
              key,
              type: 'button',
              role: 'tab',
              'aria-selected': source === key ? 'true' : 'false',
              className: `zl-seg-btn${source === key ? ' on' : ''}`,
              onClick: () => onChange(key),
            },
            label,
          ),
        ),
      );
    }

    /** One row of the local catalogue: no cover, but everything needed to grab it. */
    function catalogCard(book, onCopy) {
      const meta = [book.category, book.language, (book.formats ?? []).join('/')].filter(Boolean).join(' · ');
      return h(
        'div',
        { className: 'zl-item zl-book-row', key: book.id },
        h(
          'div',
          { className: 'zl-main' },
          h('div', { className: 'zl-title' }, book.title),
          h('div', { className: 'zl-sub' }, [book.author, meta].filter(Boolean).join(' ｜ ')),
        ),
        book.link
          ? h('a', { className: 'zl-btn sm primary', href: book.link, target: '_blank', rel: 'noreferrer noopener' }, tt('catalog.open'))
          : null,
        book.link
          ? h('button', { className: 'zl-btn sm', type: 'button', onClick: () => onCopy(book.link) }, tt('catalog.copyLink'))
          : null,
      );
    }

    function CatalogView({
      catalog,
      categories,
      formats,
      results,
      busy,
      error,
      notice,
      query,
      setQuery,
      category,
      setCategory,
      format,
      setFormat,
      onSearch,
      onMore,
      onRefresh,
      onCopy,
      page,
    }) {
      const meta = catalog ?? {};
      const loading = busy === 'catalog';
      const hasIndex = (meta.count ?? 0) > 0;
      const updated = meta.updatedAt ? new Date(meta.updatedAt).toLocaleString() : '—';
      return h(
        'div',
        { className: 'zl-searchpane' },
        h(
          'div',
          { className: 'zl-indexline' },
          h('span', { className: `zl-dot ${hasIndex ? 'on' : 'wait'}` }),
          h('span', null, `${tt('source.treasureShort')} · ${tt('catalog.books', { n: (meta.count ?? 0).toLocaleString() })}`),
          h('span', null, tt('catalog.updated', { time: updated })),
          h('div', { className: 'zl-spacer' }),
          h(
            'button',
            { className: 'zl-btn sm', type: 'button', disabled: loading, onClick: onRefresh },
            loading ? tt('catalog.refreshing') : tt('catalog.refresh'),
          ),
        ),
        meta.error ? h('div', { className: 'zl-note warn' }, meta.error) : null,
        h(
          'form',
          {
            className: 'zl-row',
            onSubmit: (event) => {
              event?.preventDefault?.();
              onSearch(query.trim(), 1);
            },
          },
          h('input', {
            className: 'zl-input grow',
            value: query,
            placeholder: tt('search.placeholder'),
            onChange: (e) => setQuery(e.target.value),
          }),
          h(
            'select',
            { className: 'zl-select', value: category, onChange: (e) => setCategory(e.target.value), title: tt('catalog.category') },
            h('option', { value: '' }, tt('catalog.allCategories')),
            ...categories.map((entry) => h('option', { value: entry.name, key: entry.name }, `${entry.name} (${entry.count})`)),
          ),
          h(
            'select',
            { className: 'zl-select', value: format, onChange: (e) => setFormat(e.target.value), title: tt('catalog.format') },
            h('option', { value: '' }, tt('search.any')),
            ...formats.map((value) => h('option', { value, key: value }, value.toUpperCase())),
          ),
          h(
            'button',
            { className: 'zl-btn primary', type: 'submit', disabled: loading || !hasIndex },
            loading ? h('span', { className: 'zl-spin' }) : tt('search.submit'),
          ),
        ),
        error ? h('div', { className: 'zl-error' }, error) : null,
        notice ? h('div', { className: 'zl-ok' }, notice) : null,
        !hasIndex && !loading ? h('div', { className: 'zl-empty' }, tt('catalog.needIndex')) : null,
        results
          ? h(
              'div',
              { className: 'zl-row', style: { gap: 12 } },
              h('span', { className: 'zl-note' }, tt('catalog.total', { n: (results.total ?? 0).toLocaleString(), page: results.page ?? page ?? 1 })),
              results.hasMore
                ? h('button', { className: 'zl-btn sm', type: 'button', disabled: loading, onClick: () => onMore() }, tt('search.more'))
                : null,
            )
          : null,
        results
          ? results.books.length === 0
            ? h('div', { className: 'zl-empty' }, tt('catalog.empty'))
            : h('div', { className: 'zl-list' }, results.books.map((book) => catalogCard(book, onCopy)))
          : hasIndex
            ? h('div', { className: 'zl-empty' }, tt('catalog.start'))
            : null,
        h('div', { className: 'zl-note' }, tt('catalog.hint')),
      );
    }

    /** Anna's Archive search view: API mode (with key) or scraping fallback. */
    function AnnasView({
      annas,
      results,
      busy,
      error,
      notice,
      query,
      setQuery,
      annasApiKey,
      setAnnApiKey,
      annasEmail,
      setAnnEmail,
      annasPassword,
      setAnnPassword,
      onSearch,
      onRefresh,
      onCredentials,
      onLogin,
      onForget,
      onOpen,
      onDownload,
    }) {
      const meta = annas ?? {};
      const loading = busy === 'annas';
      const apiMode = meta.apiMode === true;
      const hasSession = meta.hasSession === true;
      const keyConfigured = Boolean(meta.apiKey || meta.email);
      return h(
        'div',
        { className: 'zl-searchpane' },
        h(
          'div',
          { className: 'zl-indexline' },
          h('span', { className: `zl-dot ${keyConfigured ? 'on' : 'wait'}` }),
          h('span', null, `${tt('source.annasShort')} · ${apiMode ? tt('annas.apiMode') : tt('annas.scrapeMode')}`),
          h('div', { className: 'zl-spacer' }),
          h(
            'button',
            { className: 'zl-btn sm', type: 'button', disabled: loading, onClick: onRefresh },
            loading ? tt('catalog.refreshing') : tt('annas.apiMode'),
          ),
        ),
        meta.error ? h('div', { className: 'zl-note warn' }, meta.error) : null,
        !keyConfigured ? h(
          'div',
          { className: 'zl-section', style: { marginBottom: 12 } },
          h('h3', null, tt('annas.apiKey')),
          h('p', { className: 'zl-note' }, tt('annas.modeHint')),
          h('p', { className: 'zl-note' }, tt('annas.hint')),
          h(
            'div',
            { className: 'zl-field' },
            h('label', null, tt('annas.apiKey')),
            h('input', {
              className: 'zl-input',
              type: 'password',
              value: annasApiKey,
              placeholder: tt('annas.apiKeyPlaceholder'),
              onChange: (e) => setAnnApiKey(e.target.value),
            }),
          ),
          h(
            'div',
            { className: 'zl-field' },
            h('label', null, tt('annas.email')),
            h('input', {
              className: 'zl-input',
              type: 'email',
              value: annasEmail,
              placeholder: tt('annas.email'),
              onChange: (e) => setAnnEmail(e.target.value),
            }),
          ),
          h(
            'div',
            { className: 'zl-field' },
            h('label', null, tt('annas.password')),
            h('input', {
              className: 'zl-input',
              type: 'password',
              value: annasPassword,
              placeholder: tt('annas.password'),
              onChange: (e) => setAnnPassword(e.target.value),
            }),
          ),
          h(
            'div',
            { className: 'zl-row', style: { marginTop: 8 } },
            h('button', { className: 'zl-btn primary', type: 'button', disabled: loading || (!annasApiKey && !annasEmail), onClick: () => onCredentials({ apiKey: annasApiKey, email: annasEmail, password: annasPassword }) }, tt('common.save')),
            hasSession ? h('button', { className: 'zl-btn danger', type: 'button', disabled: loading, onClick: onForget }, tt('annas.forget')) : null,
          ),
        ) : null,
        keyConfigured && !hasSession && !apiMode ? h(
          'div',
          { className: 'zl-section', style: { marginBottom: 12 } },
          h('h3', null, tt('annas.signIn')),
          h(
            'div',
            { className: 'zl-row', style: { gap: 8 } },
            h('button', { className: 'zl-btn primary', type: 'button', disabled: loading, onClick: onLogin }, tt('annas.signIn')),
            h('span', { className: 'zl-note' }, '使用邮箱/密码获取会员会话 Cookie'),
          ),
        ) : null,
        h(
          'form',
          {
            className: 'zl-row',
            onSubmit: (event) => {
              event?.preventDefault?.();
              onSearch(query.trim(), 1);
            },
          },
          h('input', {
            className: 'zl-input grow',
            value: query,
            placeholder: tt('search.placeholder'),
            onChange: (e) => setQuery(e.target.value),
            disabled: loading,
          }),
          h(
            'button',
            { className: 'zl-btn primary', type: 'submit', disabled: loading },
            loading ? h('span', { className: 'zl-spin' }) : tt('search.submit'),
          ),
        ),
        error ? h('div', { className: 'zl-error' }, error) : null,
        notice ? h('div', { className: 'zl-ok' }, notice) : null,
        results
          ? h(
              'div',
              { className: 'zl-row', style: { gap: 12 } },
              h('span', { className: 'zl-note' }, tt('catalog.total', { n: (results.total ?? 0).toLocaleString(), page: results.page ?? 1 })),
              results.hasMore
                ? h('button', { className: 'zl-btn sm', type: 'button', disabled: loading, onClick: () => onSearch(query, (results.page ?? 1) + 1) }, tt('search.more'))
                : null,
            )
          : null,
        results
          ? results.books.length === 0
            ? h('div', { className: 'zl-empty' }, tt('catalog.empty'))
            : h('div', { className: 'zl-list' }, results.books.map((book) => annasCard(book, onOpen, onDownload)))
          : h('div', { className: 'zl-empty' }, tt('catalog.start')),
      );
    }

    /** One row for Anna's Archive search result: shows title, format, size, and actions. */
    function annasCard(book, onOpen, onDownload) {
      const meta = [book.format, book.filesize, book.language].filter(Boolean).join(' · ');
      return h(
        'div',
        { className: 'zl-item zl-book-row', key: book.id },
        h(
          'div',
          { className: 'zl-main' },
          h('div', { className: 'zl-title' }, book.title),
          book.author ? h('div', { className: 'zl-sub' }, [book.author, meta].filter(Boolean).join(' ｜ ')) : h('div', { className: 'zl-sub' }, meta),
        ),
        h('a', { className: 'zl-btn sm primary', href: book.link, target: '_blank', rel: 'noreferrer noopener' }, tt('catalog.open')),
        book.md5 ? h('button', { className: 'zl-btn sm', type: 'button', onClick: () => onDownload(book) }, tt('book.download')) : null,
      );
    }

    function BookView({ book, quota, busy, error, onBack, onDownload }) {
      if (!book) return h('div', { className: 'zl-empty' }, tt('search.start'));
      const rows = [
        ['meta.author', book.author],
        ['meta.publisher', book.publisher],
        ['meta.year', book.year],
        ['meta.language', book.language],
        ['meta.pages', book.pages],
        ['meta.isbn', book.isbn],
        ['meta.size', book.filesize],
        ['meta.format', book.extension],
        ['meta.series', book.series],
        ['meta.category', book.category],
        ['meta.rating', book.rating],
        ['meta.mirror', book.host],
      ].filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '');
      return h(
        'div',
        null,
        h('button', { className: 'zl-btn sm ghost', type: 'button', onClick: onBack }, `← ${tt('book.back')}`),
        error ? h('div', { className: 'zl-error' }, error) : null,
        h(
          'div',
          { className: 'zl-detail', style: { marginTop: 12 } },
          h(Cover, { src: book.coverUrl || book.cover, title: book.title, className: 'zl-detail-cover' }),
          h(
            'div',
            { className: 'zl-detail-main' },
            h('h2', null, book.title || '(untitled)'),
            book.author ? h('div', { className: 'zl-author' }, book.author) : null,
            h(
              'table',
              { className: 'zl-table' },
              h(
                'tbody',
                null,
                rows.map(([key, value]) =>
                  h('tr', { key }, h('td', null, tt(key)), h('td', null, String(value))),
                ),
              ),
            ),
            h(
              'div',
              { className: 'zl-row', style: { marginTop: 10 } },
              h(
                'button',
                { className: 'zl-btn primary', type: 'button', onClick: () => onDownload(book), disabled: busy === 'download' },
                busy === 'download' ? h('span', { className: 'zl-spin' }) : tt('book.download'),
              ),
              book.href
                ? h(
                    'a',
                    {
                      className: 'zl-btn',
                      href: `https://${book.host}${book.href}`,
                      target: '_blank',
                      rel: 'noreferrer noopener',
                    },
                    tt('book.open'),
                  )
                : null,
              quota
                ? h(
                    'span',
                    { className: 'zl-note' },
                    `${tt('account.quota')}: ${quota.limit ? `${quota.used}/${quota.limit}` : tt('account.quotaNone')}`,
                  )
                : null,
            ),
            h('h3', { style: { margin: '14px 0 0', fontSize: 13 } }, tt('book.desc')),
            h('div', { className: 'zl-desc' }, book.description || tt('book.noDesc')),
          ),
        ),
      );
    }

    function AccountView({ state, busy, error, notice, onLogin, onLogout, onSwitch, onForget, onQuota }) {
      const [email, setEmail] = useState('');
      const [password, setPassword] = useState('');
      const quota = state.quota ?? {};
      const percent = quota.limit > 0 ? Math.min(100, Math.round((Number(quota.used ?? 0) / quota.limit) * 100)) : 0;
      const barClass = percent >= 90 ? 'zl-bar bad' : percent >= 70 ? 'zl-bar warn' : 'zl-bar';
      return h(
        'div',
        null,
        error ? h('div', { className: 'zl-error' }, error) : null,
        notice ? h('div', { className: 'zl-ok' }, notice) : null,
        h(
          'div',
          { className: 'zl-section' },
          h('h3', null, tt('account.quota')),
          state.account?.hasSession
            ? h(
                'div',
                { className: 'zl-quota' },
                h('div', { className: 'zl-row' }, h('strong', null, quota.limit ? `${quota.used ?? 0} / ${quota.limit}` : tt('account.quotaNone'))),
                h('div', { className: barClass, style: { marginTop: 6 } }, h('i', { style: { width: `${quota.limit ? percent : 0}%` } })),
                h('div', { className: 'zl-row', style: { marginTop: 8 } }, h('span', { className: 'zl-note' }, tt('account.quotaSource', { source: tt(`account.source.${quota.source ?? 'none'}`) })), h('button', { className: 'zl-btn sm', type: 'button', onClick: onQuota, disabled: busy === 'quota' }, tt('account.quotaRefresh'))),
              )
            : h('div', { className: 'zl-note' }, tt('account.source.anonymous')),
        ),
        state.account?.hasSession
          ? h(
              'div',
              { className: 'zl-section' },
              h('h3', null, tt('account.signedIn')),
              h('div', { className: 'zl-row' }, h('strong', null, state.account.email), h('span', { className: 'zl-note' }, state.activeHost)),
              h(
                'div',
                { className: 'zl-row', style: { marginTop: 10 } },
                h('button', { className: 'zl-btn danger', type: 'button', onClick: onLogout, disabled: busy === 'logout' }, tt('account.logout')),
              ),
            )
          : h(
              'div',
              { className: 'zl-section' },
              h('h3', null, tt('account.signIn')),
              h(
                'form',
                {
                  onSubmit: (e) => {
                    e.preventDefault();
                    onLogin(email.trim(), password);
                  },
                },
                h(Field, { label: tt('account.email') }, h('input', { className: 'zl-input', type: 'email', value: email, autoComplete: 'username', onChange: (e) => setEmail(e.target.value), required: true })),
                h(Field, { label: tt('account.password') }, h('input', { className: 'zl-input', type: 'password', value: password, autoComplete: 'current-password', onChange: (e) => setPassword(e.target.value), required: true })),
                h('button', { className: 'zl-btn primary', type: 'submit', disabled: busy === 'login' || !email.trim() || !password }, busy === 'login' ? h('span', { className: 'zl-spin' }) : tt('account.submit')),
              ),
              h('p', { className: 'zl-note' }, tt('account.hint')),
            ),
        h(
          'div',
          { className: 'zl-section' },
          h('h3', null, tt('account.accounts')),
          state.accounts.length === 0
            ? h('div', { className: 'zl-note' }, tt('account.noAccounts'))
            : h(
                'div',
                { className: 'zl-list' },
                state.accounts.map((account) =>
                  h(
                    'div',
                    { className: 'zl-item', key: account.id },
                    h('span', { className: `zl-dot ${account.hasSession ? 'on' : 'off'}` }),
                    h('div', { className: 'zl-main' }, h('div', null, account.email), h('div', { className: 'zl-sub' }, account.hasSession ? tt('account.signedIn') : tt('mirrors.down'))),
                    account.current
                      ? h('span', { className: 'zl-tag' }, tt('account.current'))
                      : h('button', { className: 'zl-btn sm', type: 'button', onClick: () => onSwitch(account.id), disabled: !account.hasSession || busy === 'switch' }, tt('account.switch')),
                    h('button', { className: 'zl-btn sm danger', type: 'button', onClick: () => onForget(account.id) }, tt('account.forget')),
                  ),
                ),
              ),
        ),
      );
    }

    function MirrorsView({ state, busy, error, notice, onCheck, onUse, onAdd, onRemove }) {
      const [host, setHost] = useState('');
      return h(
        'div',
        null,
        error ? h('div', { className: 'zl-error' }, error) : null,
        notice ? h('div', { className: 'zl-ok' }, notice) : null,
        h(
          'div',
          { className: 'zl-section' },
          h('h3', null, tt('mirrors.title')),
          h(
            'div',
            { className: 'zl-row' },
            h('button', { className: 'zl-btn primary', type: 'button', onClick: onCheck, disabled: busy === 'mirrors' }, busy === 'mirrors' ? h('span', { className: 'zl-spin' }) : tt('mirrors.checkAll')),
            h('input', { className: 'zl-input grow', value: host, placeholder: tt('mirrors.addPlaceholder'), onChange: (e) => setHost(e.target.value) }),
            h(
              'button',
              {
                className: 'zl-btn',
                type: 'button',
                disabled: !host.trim() || busy === 'mirrors',
                onClick: () => {
                  onAdd(host.trim());
                  setHost('');
                },
              },
              tt('mirrors.add'),
            ),
          ),
          h('p', { className: 'zl-note' }, tt('mirrors.hint')),
          h(
            'div',
            { className: 'zl-list', style: { marginTop: 10 } },
            state.mirrors.map((mirror) =>
              h(
                'div',
                { className: 'zl-item', key: mirror.host },
                h('span', { className: `zl-dot ${mirror.ok === true ? 'on' : mirror.ok === false ? 'off' : 'wait'}` }),
                h(
                  'div',
                  { className: 'zl-main' },
                  h('div', null, mirror.host),
                  h(
                    'div',
                    { className: 'zl-sub' },
                    [
                      mirror.ok === true ? tt('mirrors.ok') : mirror.ok === false ? tt('mirrors.down') : tt('mirrors.unknown'),
                      mirror.ms ? tt('mirrors.latency', { ms: mirror.ms }) : '',
                      mirror.note,
                    ]
                      .filter(Boolean)
                      .join(' · '),
                  ),
                ),
                mirror.host === state.activeHost
                  ? h('span', { className: 'zl-tag' }, tt('mirrors.active'))
                  : h('button', { className: 'zl-btn sm', type: 'button', onClick: () => onUse(mirror.host) }, tt('mirrors.use')),
                h('button', { className: 'zl-btn sm danger', type: 'button', onClick: () => onRemove(mirror.host) }, tt('mirrors.remove')),
              ),
            ),
          ),
        ),
      );
    }

    function SettingsView({ state, busy, error, notice, onSave, onClear, onBrowse, downloads }) {
      const [dir, setDir] = useState(state.settings.downloadDir ?? '');
      const [proxy, setProxy] = useState(state.settings.proxy ?? '');
      const [timeout, setTimeoutValue] = useState(state.settings.timeoutMs ?? 15000);
      useEffect(() => setDir(state.settings.downloadDir ?? ''), [state.settings.downloadDir]);
      useEffect(() => setProxy(state.settings.proxy ?? ''), [state.settings.proxy]);
      useEffect(() => setTimeoutValue(state.settings.timeoutMs ?? 15000), [state.settings.timeoutMs]);
      return h(
        'div',
        null,
        error ? h('div', { className: 'zl-error' }, error) : null,
        notice ? h('div', { className: 'zl-ok' }, notice) : null,
        h(
          'div',
          { className: 'zl-section' },
          h(
            Field,
            { label: tt('settings.downloadDir') },
            h(
              'div',
              { className: 'zl-row' },
              h('input', { className: 'zl-input grow', value: dir, onChange: (e) => setDir(e.target.value), spellCheck: false }),
              onBrowse
                ? h(
                    'button',
                    {
                      className: 'zl-btn',
                      type: 'button',
                      onClick: async () => {
                        const picked = await onBrowse();
                        if (picked) setDir(picked);
                      },
                    },
                    tt('settings.browse'),
                  )
                : null,
            ),
          ),
          h(Field, { label: tt('settings.proxy') }, h('input', { className: 'zl-input', value: proxy, placeholder: tt('settings.proxyPlaceholder'), onChange: (e) => setProxy(e.target.value), spellCheck: false })),
          h(Field, { label: tt('settings.timeout') }, h('input', { className: 'zl-input', type: 'number', min: 3000, max: 120000, step: 1000, value: timeout, onChange: (e) => setTimeoutValue(Number(e.target.value) || 15000) })),
          h(
            'div',
            { className: 'zl-row' },
            h('button', { className: 'zl-btn primary', type: 'button', disabled: busy === 'settings', onClick: () => onSave({ downloadDir: dir, proxy, timeoutMs: timeout }) }, tt('settings.save')),
            onClear ? h('button', { className: 'zl-btn ghost', type: 'button', onClick: onClear }, tt('dl.clear')) : null,
          ),
        ),
        h(
          'div',
          { className: 'zl-section' },
          h('h3', null, tt('settings.history')),
          downloads.length === 0
            ? h('div', { className: 'zl-note' }, tt('settings.noHistory'))
            : h(
                'div',
                { className: 'zl-list' },
                downloads.map((item) =>
                  h(
                    'div',
                    { className: 'zl-item', key: item.id },
                    h('span', { className: `zl-dot ${item.status === 'done' ? 'on' : item.status === 'failed' ? 'off' : 'wait'}` }),
                    h(
                      'div',
                      { className: 'zl-main', title: item.file || item.error || '' },
                      h('div', null, [item.author, item.title].filter(Boolean).join(' - ') || item.title),
                      h('div', { className: 'zl-sub' }, item.status === 'failed' ? item.error : item.file || `${formatBytes(item.bytes)}${item.extension ? ` · ${item.extension.toUpperCase()}` : ''}`),
                    ),
                    h('span', { className: 'zl-tag' }, item.status === 'done' ? tt('dl.done') : item.status === 'failed' ? tt('dl.failed') : tt('dl.running')),
                  ),
                ),
              ),
        ),
      );
    }

    /* ---------------- panel ---------------- */

    function Panel({ closePanel, pickDirectory }) {
      const [state, setState] = useState(null);
      const [tab, setTab] = useState('search');
      const [busy, setBusy] = useState('');
      const [error, setError] = useState('');
      const [notice, setNotice] = useState('');
      // `undefined`, not `null`: the offline test harness injects a snapshot for
      // exactly one `useState(null)` per panel, the state itself
      const [results, setResults] = useState(undefined);
      const [book, setBook] = useState(undefined);
      const [page, setPage] = useState(1);
      const [filters, setFilters] = useState({ query: '', lang: '', ext: '', sort: '' });
      const [downloads, setDownloads] = useState([]);
      // second source: the locally cached Ebook Treasure Chest index
      const [source, setSource] = useState('zlibrary');
      const [catalog, setCatalog] = useState(undefined);
      const [categories, setCategories] = useState([]);
      const [formats, setFormats] = useState([]);
      const [category, setCategory] = useState('');
      const [format, setFormat] = useState('');
      // third source: Anna's Archive
      const [annas, setAnn] = useState(undefined);
      const [annasApiKey, setAnnApiKey] = useState('');
      const [annasEmail, setAnnEmail] = useState('');
      const [annasPassword, setAnnPassword] = useState('');
      const userPickedSource = useRef(false);
      const mounted = useRef(true);

      useEffect(() => {
        mounted.current = true;
        return () => {
          mounted.current = false;
        };
      }, []);

      const applyState = useCallback((next) => {
        if (!mounted.current || !next) return;
        setState(next);
        if (Array.isArray(next.downloads)) setDownloads(next.downloads);
      }, []);

      const run = useCallback(
        async (label, action) => {
          setBusy(label);
          setError('');
          setNotice('');
          try {
            const result = await action();
            if (result && typeof result === 'object' && 'settings' in result) applyState(result);
            return result;
          } catch (caught) {
            if (mounted.current) setError(String(caught?.message ?? caught));
            return null;
          } finally {
            if (mounted.current) setBusy('');
          }
        },
        [applyState],
      );

      useEffect(() => {
        void run('', () => request('state'));
      }, [run]);

      // keep the download strip live while anything is in flight. The shell keeps
      // this panel mounted while hidden, so idle polling would run forever.
      useEffect(() => {
        if (!downloads.some((d) => d.status === 'running')) return undefined;
        const id = setInterval(() => {
          request('downloads')
            .then((payload) => {
              if (!mounted.current) return;
              setDownloads(payload.downloads ?? []);
              if (payload.quota) setState((prev) => (prev ? { ...prev, quota: payload.quota } : prev));
            })
            .catch(() => {});
        }, 1000);
        return () => clearInterval(id);
      }, [downloads]);

      // history and quota should be current when their tabs are opened
      useEffect(() => {
        if (tab !== 'settings' && tab !== 'account') return undefined;
        let cancelled = false;
        request('downloads')
          .then((payload) => {
            if (cancelled || !mounted.current) return;
            setDownloads(payload.downloads ?? []);
            if (payload.quota) setState((prev) => (prev ? { ...prev, quota: payload.quota } : prev));
          })
          .catch(() => {});
        return () => {
          cancelled = true;
        };
      }, [tab]);

      const doSearch = useCallback(
        (query, nextPage = 1) => {
          if (!query) return;
          setPage(nextPage);
          setFilters((prev) => ({ ...prev, query }));
          void run('search', async () => {
            const params = new URLSearchParams({ q: query, page: String(nextPage) });
            if (filters.lang) params.set('lang', filters.lang);
            if (filters.ext) params.set('ext', filters.ext);
            if (filters.sort) params.set('sort', filters.sort);
            const payload = await request(`search?${params.toString()}`);
            if (nextPage > 1) {
              setResults((prev) =>
                prev
                  ? { ...payload, books: [...prev.books, ...payload.books], count: (prev.count ?? 0) + (payload.count ?? 0) }
                  : payload,
              );
            } else {
              setResults(payload);
            }
            return payload;
          });
        },
        [run, filters],
      );

      /** Search the locally cached treasure-chest index. */
      const doCatalogSearch = useCallback(
        (query, nextPage = 1) => {
          setPage(nextPage);
          setFilters((prev) => ({ ...prev, query }));
          void run('catalog', async () => {
            const params = new URLSearchParams({ q: query, page: String(nextPage) });
            if (category) params.set('category', category);
            if (format) params.set('format', format);
            const payload = await request(`catalog?${params.toString()}`);
            if (payload.catalog && mounted.current) setCatalog(payload.catalog);
            setResults((prev) =>
              nextPage > 1 && prev
                ? {
                    ...payload,
                    books: [...prev.books, ...payload.books],
                    count: (prev.count ?? 0) + (payload.count ?? 0),
                  }
                : payload,
            );
            return payload;
          });
        },
        [category, format, run],
      );

      /** Force a fresh download of all-books.json (about 1 MB). */
      const refreshCatalog = useCallback(() => {
        void run('catalog', async () => {
          const payload = await request('catalog/refresh', {});
          if (mounted.current) {
            setCatalog(payload.catalog);
            setCategories(payload.categories ?? []);
            setFormats(payload.formats ?? []);
            setNotice(tt('catalog.refreshed', { n: (payload.catalog?.count ?? 0).toLocaleString() }));
          }
          return payload;
        });
      }, [run]);

      const copyLink = useCallback(async (text) => {
        try {
          await navigator.clipboard.writeText(text);
          if (mounted.current) setNotice(tt('common.copied'));
        } catch {
          // no clipboard permission: show the link so it can be copied by hand
          if (mounted.current) setError(text);
        }
      }, []);

      // read the index status (count/categories/formats) whenever the local
      // source is shown; the host warms the index at boot, so this is cheap
      useEffect(() => {
        if (source !== 'treasure') return undefined;
        let cancelled = false;
        request('catalog/status')
          .then((payload) => {
            if (cancelled || !mounted.current) return;
            setCatalog(payload.catalog);
            setCategories(payload.categories ?? []);
            setFormats(payload.formats ?? []);
          })
          .catch(() => {});
        return () => {
          cancelled = true;
        };
      }, [source]);

      // every Z-Library mirror can be blocked from a given network, while the
      // local index needs none of them: fall back to it on its own, once
      useEffect(() => {
        if (userPickedSource.current || source !== 'zlibrary') return;
        const mirrors = state?.mirrors ?? [];
        const allDead = mirrors.length > 0 && mirrors.every((mirror) => mirror.ok === false);
        if (allDead && (state?.catalog?.count ?? 0) > 0) setSource('treasure');
      }, [state, source]);

      const openBook = useCallback(
        (target) => {
          setBook({ ...target, coverUrl: target.coverUrl, host: target.mirror ?? state?.activeHost ?? '' });
          setTab('book');
          void run('book', async () => {
            const params = new URLSearchParams({ href: target.href ?? '', id: target.id ?? '' });
            const payload = await request(`book?${params.toString()}`);
            if (payload.book) setBook(payload.book);
            return payload;
          });
        },
        [run, state],
      );

      const download = useCallback(
        (target) => {
          void run('download', async () => {
            const payload = await request('download', {
              id: target.id,
              href: target.href,
              title: target.title,
              author: target.author,
              extension: target.extension,
              downloadHref: target.downloadHref ?? '',
            });
            if (payload.downloads) setDownloads(payload.downloads);
            setNotice(tt('dl.start'));
            return payload;
          });
        },
        [run],
      );

      const doAnnasSearch = useCallback(
        (query, nextPage = 1) => {
          if (!query) return;
          setPage(nextPage);
          setFilters((prev) => ({ ...prev, query }));
          void run('annas', async () => {
            const params = new URLSearchParams({ q: query, page: String(nextPage) });
            const payload = await request(`annas?${params.toString()}`);
            if (nextPage > 1) {
              setResults((prev) =>
                prev
                  ? { ...payload, books: [...prev.books, ...payload.books], total: (prev.total ?? 0) + (payload.total ?? 0), page: payload.page }
                  : payload,
              );
            } else {
              setResults(payload);
            }
            return payload;
          });
        },
        [run, filters],
      );

      const refreshAnnas = useCallback(() => {
        void run('annas', () => request('annas/status'));
      }, [run]);

      const saveAnnasCredentials = useCallback(
        (creds) => {
          void run('annas', async () => {
            const payload = await request('annas/credentials', creds);
            if (payload.annas) setAnn(payload.annas);
            setNotice(tt('common.saved'));
            return payload;
          });
        },
        [run],
      );

      const loginAnnas = useCallback(() => {
        void run('annas', async () => {
          const payload = await request('annas/login', {});
          if (payload.annas) setAnn(payload.annas);
          setNotice(payload.annas?.hasSession ? tt('annas.signedIn') : tt('annas.signInFailed'));
          return payload;
        });
      }, [run]);

      const forgetAnnas = useCallback(() => {
        void run('annas', async () => {
          const payload = await request('annas/forget', {});
          setAnn(payload.annas ?? {});
          setAnnApiKey('');
          setAnnEmail('');
          setAnnPassword('');
          setNotice(tt('annas.forgotten'));
          return payload;
        });
      }, [run]);

      if (!state) {
        return h(
          'div',
          { className: 'zl-root' },
          h('div', { className: 'zl-head' }, h(PanelIcon, { size: 18 }), h('h1', null, tt('panel.title'))),
          h('div', { className: 'zl-body' }, error ? h('div', { className: 'zl-error' }, error) : h('div', { className: 'zl-empty' }, tt('common.loading'))),
        );
      }

      const activeMirror = state.mirrors.find((m) => m.host === state.activeHost);
      const quota = state.quota ?? {};
      const quotaText = quota.limit > 0 ? `${quota.used ?? 0}/${quota.limit}` : quota.source === 'local' && quota.used > 0 ? `${quota.used}` : '—';

      const tabs = [
        ['search', tt('tab.search')],
        ['book', tt('tab.book')],
        ['account', tt('tab.account')],
        ['mirrors', tt('tab.mirrors')],
        ['settings', tt('tab.settings')],
      ];

      return h(
        'div',
        { className: 'zl-root' },
        h(
          'div',
          { className: 'zl-head' },
          h(PanelIcon, { size: 18, active: true }),
          h('h1', null, tt('panel.title')),
          source === 'treasure'
            ? h(
                'span',
                { className: 'zl-chip', title: catalog?.source ?? '' },
                h('span', { className: `zl-dot ${(catalog?.count ?? 0) > 0 ? 'on' : 'wait'}` }),
                `${tt('source.treasureShort')} ${(catalog?.count ?? 0).toLocaleString()}`,
              )
            : source === 'annas'
              ? h(
                  'span',
                  { className: 'zl-chip', title: annas?.source ?? '' },
                  h('span', { className: `zl-dot ${(annas?.keyConfigured ? 'on' : 'wait')}` }),
                  `${tt('source.annasShort')} ${annas?.apiMode ? tt('annas.apiMode') : tt('annas.scrapeMode')}`,
                )
              : h(
                  'span',
                  { className: 'zl-chip', title: state.activeHost },
                  h('span', { className: `zl-dot ${activeMirror?.ok === true ? 'on' : activeMirror?.ok === false ? 'off' : 'wait'}` }),
                  state.activeHost || tt('mirrors.unknown'),
                ),
          source === 'treasure'
            ? null
            : source === 'annas'
              ? null
              : h(
                  'span',
                  { className: 'zl-chip', title: tt('account.quota') },
                  h('span', { className: `zl-dot ${state.account?.hasSession ? 'on' : 'wait'}` }),
                  `${tt('account.quota')} ${quotaText}`,
                ),
          state.account?.hasSession ? h('span', { className: 'zl-chip', title: state.account.email }, state.account.email) : null,
          h('div', { className: 'zl-spacer' }),
          h(
            'button',
            { className: 'zl-icon-btn', type: 'button', title: tt('panel.refresh'), onClick: () => void run('', () => request('state')) },
            h(
              'svg',
              { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' },
              h('path', { d: 'M20 11a8 8 0 1 0-2.3 6.3' }),
              h('path', { d: 'M20 5v6h-6' }),
            ),
          ),
          closePanel
            ? h(
                'button',
                { className: 'zl-icon-btn', type: 'button', title: tt('panel.close'), onClick: closePanel },
                h(
                  'svg',
                  { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' },
                  h('path', { d: 'M6 6l12 12M18 6L6 18' }),
                ),
              )
            : null,
        ),
        h(
          'div',
          { className: 'zl-tabs' },
          tabs.map(([key, label]) =>
            h('button', { className: `zl-tab${tab === key ? ' on' : ''}`, type: 'button', key, onClick: () => setTab(key) }, label),
          ),
        ),
        h(
          'div',
          { className: 'zl-body' },
          tab === 'search'
            ? h(
                'div',
                { className: 'zl-searchpane' },
                h(SourceSwitch, {
                  source,
                  onChange: (next) => {
                    userPickedSource.current = true;
                    setSource(next);
                    setResults(undefined);
                    setError('');
                    setNotice('');
                  },
                }),
                source === 'treasure'
                  ? h(CatalogView, {
                      catalog,
                      categories,
                      formats,
                      results,
                      busy,
                      error,
                      notice,
                      query: filters.query,
                      setQuery: (value) => setFilters((prev) => ({ ...prev, query: value })),
                      category,
                      setCategory,
                      format,
                      setFormat,
                      onSearch: doCatalogSearch,
                      onMore: () => doCatalogSearch(filters.query, page + 1),
                      onRefresh: refreshCatalog,
                      onCopy: copyLink,
                      page,
                    })
                  : source === 'annas'
                    ? h(AnnasView, {
                        annas,
                        results,
                        busy,
                        error,
                        notice,
                        query: filters.query,
                        setQuery: (value) => setFilters((prev) => ({ ...prev, query: value })),
                        annasApiKey,
                        setAnnApiKey,
                        annasEmail,
                        setAnnEmail,
                        annasPassword,
                        setAnnPassword,
                        onSearch: doAnnasSearch,
                        onRefresh: refreshAnnas,
                        onCredentials: saveAnnasCredentials,
                        onLogin: loginAnnas,
                        onForget: forgetAnnas,
                        onOpen: openBook,
                        onDownload: download,
                      })
                    : h(SearchView, {
                        state,
                        results,
                        busy,
                        error,
                        notice,
                        filters,
                        setQuery: (value) => setFilters((prev) => ({ ...prev, query: value })),
                        setLang: (value) => setFilters((prev) => ({ ...prev, lang: value })),
                        setExt: (value) => setFilters((prev) => ({ ...prev, ext: value })),
                        setSort: (value) => setFilters((prev) => ({ ...prev, sort: value })),
                        onSearch: (value) => doSearch(value, 1),
                        onOpen: openBook,
                        onDownload: download,
                        onMore: () => doSearch(filters.query, page + 1),
                      }),
              )
            : tab === 'book'
              ? h(BookView, { book, quota, busy, error, onBack: () => setTab('search'), onDownload: download })
              : tab === 'account'
                ? h(AccountView, {
                    state,
                    busy,
                    error,
                    notice,
                    onLogin: (email, password) =>
                      void run('login', async () => {
                        const payload = await request('login', { email, password });
                        setNotice(payload.account?.email ?? '');
                        return payload;
                      }),
                    onLogout: () => void run('logout', () => request('logout', {})),
                    onSwitch: (id) => void run('switch', () => request('switch', { id })),
                    onForget: (id) => void run('forget', () => request('forget', { id })),
                    onQuota: () => void run('quota', () => request('quota')),
                  })
                : tab === 'mirrors'
                  ? h(MirrorsView, {
                      state,
                      busy,
                      error,
                      notice,
                      onCheck: () => void run('mirrors', () => request('mirrors/check', {})),
                      onUse: (host) => void run('', () => request('mirrors/select', { host })),
                      onAdd: (host) => void run('mirrors', () => request('mirrors/add', { host })),
                      onRemove: (host) => void run('', () => request('mirrors/remove', { host })),
                    })
                  : h(SettingsView, {
                      state,
                      busy,
                      error,
                      notice,
                      downloads,
                      onBrowse: pickDirectory,
                      onClear: () => void run('', () => request('downloads/clear', {})),
                      onSave: (patch) =>
                        void run('settings', async () => {
                          const payload = await request('settings', patch);
                          setNotice(tt('settings.saved'));
                          return payload;
                        }),
                    }),
        ),
        downloads.some((d) => d.status === 'running')
          ? h(
              'div',
              { className: 'zl-foot' },
              downloads
                .filter((d) => d.status === 'running')
                .map((item) => {
                  const percent = item.total > 0 ? Math.min(100, Math.round((item.bytes / item.total) * 100)) : 0;
                  return h(
                    'div',
                    { className: 'zl-dl', key: item.id },
                    h('span', { className: 'zl-spin' }),
                    h('span', { style: { flex: '0 1 240px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, [item.author, item.title].filter(Boolean).join(' - ')),
                    h('div', { className: 'zl-bar' }, h('i', { style: { width: `${item.total > 0 ? percent : 100}%`, opacity: item.total > 0 ? 1 : 0.4 } })),
                    h('span', { className: 'zl-note' }, item.total > 0 ? `${percent}%` : formatBytes(item.bytes)),
                    h('span', { className: 'zl-note' }, formatBytes(item.bytes)),
                  );
                }),
            )
          : null,
      );
    }

    /* ---------------- mounting ---------------- */

    function apply(ctx) {
      mountCss();
      ctx.effect(() => {
        try {
          return ctx.locale.register(NS, { zh, en });
        } catch {
          return () => {};
        }
      }, 'zlibrary: dictionaries');

      try {
        translate = ctx.locale.bind(NS);
      } catch {
        translate = (key) => key;
      }

      const layout = () => {
        try {
          return ctx.get?.('layout', false);
        } catch {
          return undefined;
        }
      };
      const closePanel = () => {
        try {
          layout()?.selectPanel?.(null);
        } catch {
          // the shell owns panel selection; failing here just leaves it open
        }
      };
      const pickDirectory = async () => {
        try {
          const workspace = ctx.get?.('uiWorkspace', false);
          if (typeof workspace?.pickDirectory !== 'function') return null;
          return await workspace.pickDirectory();
        } catch {
          return null;
        }
      };

      ctx.effect(() => {
        const disposers = [];
        disposers.push(
          ctx.slots.inject('sidebar.panellist', () =>
            ctx.slots.register(
              { name: 'sidebar.panellist', id: PANEL_ID, order: ORDER, label: () => tt('entry.label'), locale: NS },
              (props) => h(PanelIcon, { size: props?.size, active: props?.active === true }),
            ),
          ),
        );
        disposers.push(
          ctx.slots.inject('main', () =>
            ctx.slots.register(
              {
                name: 'main',
                key: PANEL_ID,
                locale: NS,
                inject: () => ({ closePanel, pickDirectory }),
              },
              (props) => h(Panel, props),
            ),
          ),
        );
        return () => {
          for (const dispose of disposers.splice(0)) dispose();
        };
      }, 'zlibrary: panel');
    }

    return {
      name: NS,
      inject: ['slots', 'locale'],
      apply,
      /** Test seam: the view components, exercised by tests/run.mjs. */
      __views: {
        Panel,
        PanelIcon,
        Cover,
        SearchView,
        SourceSwitch,
        CatalogView,
        catalogCard,
        BookView,
        AnnasView,
        annasCard,
        AccountView,
        MirrorsView,
        SettingsView,
        Meta,
        Field,
      },
      __api: { request, formatBytes, relativePath },
    };
  },
});
