/* X说拆分脚本：书架/收藏/发现/我的/书单/搜索页（原 index 内联脚本块）。
   详情/目录/阅读路径不加载本文件，降低 WKWebView 常驻脚本基线；
   首次进入标签页/书单/搜索时由 __ensureTabs 按需注入。
   状态对象（shelfUi/discoverUi/mineUi/discoverHost）已在
   index 主脚本里建好，这里用 || 复用同一份，不重置选择/滚动。 */

      "use strict";
      /* ================= 书架 / 收藏 ================= */
      function mediaOf(sourceId) {
        var s = storedOf(sourceId);
        var t = s ? s.source.bookSourceType : undefined;
        if (t === 1) return "audio";
        if (t === 2) return "comic";
        if (t === 4) return "video";
        return "novel";
      }
      function sourceUsable(sourceId) { var s = storedOf(sourceId); return Boolean(s && s.enabled); }
      var shelfUi = shelfUi || { media: "novel", query: "", editing: false };
      var shelfRenderSeq = 0;

      /* ---------- 长按菜单 / 确认框 / 改名框（书架·收藏·书源共用） ----------
         长按约 480ms 触发，手指移动超过 10px（纵滑页面）立即取消，不与滑动冲突；触发后吞掉随之而来的
         click，普通点按进书不受影响。菜单是锚定在长按位置旁的
         毛玻璃浮层，点外部/Esc 关闭，底下页面不重绘、不闪。 */
      /* 底部大弹层关闭下滑约 260ms，节点等动画播完再移除；
         系统减少动态时 CSS 已关动画，立即移除不挡点按。 */
      function sheetCloseDelay() {
        return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 280;
      }
      function attachLongPress(node, handler) {
        var timer = 0, pressTimer = 0, sx = 0, sy = 0, firedAt = 0, menuAt = 0;
        function clearTimers() {
          if (timer) { window.clearTimeout(timer); timer = 0; }
          if (pressTimer) { window.clearTimeout(pressTimer); pressTimer = 0; }
          node.classList.remove("lp-pressing");
        }
        node.addEventListener("pointerdown", function (e) {
          if (e.pointerType === "mouse" && e.button !== 0) return;
          if (e.target && e.target.closest && e.target.closest(".switch")) return;
          sx = e.clientX; sy = e.clientY;
          clearTimers();
          pressTimer = window.setTimeout(function () { node.classList.add("lp-pressing"); }, 180);
          timer = window.setTimeout(function () {
            timer = 0;
            firedAt = Date.now();
            clearTimers();
            if (Date.now() - menuAt < 1000) return;
            menuAt = Date.now();
            if (navigator.vibrate) { try { navigator.vibrate(10); } catch (err) { /* 忽略 */ } }
            handler(sx, sy);
          }, 480);
        });
        node.addEventListener("pointermove", function (e) {
          if (!timer) return;
          if (Math.abs(e.clientX - sx) > 10 || Math.abs(e.clientY - sy) > 10) clearTimers();
        });
        node.addEventListener("pointerup", clearTimers);
        node.addEventListener("pointercancel", clearTimers);
        node.addEventListener("pointerleave", clearTimers);
        node.addEventListener("click", function (e) {
          if (firedAt && Date.now() - firedAt < 800) {
            e.preventDefault();
            e.stopPropagation();
            firedAt = 0;
          }
        }, true);
        /* 桌面右键也弹同一菜单；iOS 长按可能先/后触发
           contextmenu，用 menuAt 去重，不重复弹、不闪。 */
        node.addEventListener("contextmenu", function (e) {
          e.preventDefault();
          if (e.target && e.target.closest && e.target.closest(".switch")) return;
          if (Date.now() - menuAt < 1000) return;
          menuAt = Date.now();
          firedAt = Date.now();
          clearTimers();
          handler(e.clientX, e.clientY);
        });
      }
      function closeLpMenu() {
        var mask = document.querySelector(".lp-menu-mask");
        if (!mask) return;
        mask.classList.add("closing");
        window.setTimeout(function () { if (mask.parentNode) mask.parentNode.removeChild(mask); }, 180);
      }
      function openLpMenu(x, y, head, items) {
        closeLpMenu();
        var mask = el('<div class="lp-menu-mask"></div>');
        var menu = el('<div class="lp-menu" role="menu"></div>');
        var h = head ? '<div class="lp-menu-head">' + esc(head) + "</div>" : "";
        h += items.map(function (it, i) {
          return '<button type="button" role="menuitem" class="lp-menu-item' + (it.danger ? " danger" : "") +
            '" data-lp-idx="' + i + '">' + icon(it.icon, 21, 1.9) + "<span>" + esc(it.label) + "</span></button>";
        }).join("");
        menu.innerHTML = h;
        mask.appendChild(menu);
        document.body.appendChild(mask);
        var mw = menu.offsetWidth, mh = menu.offsetHeight;
        var left = Math.min(Math.max(16, x - 36), Math.max(16, window.innerWidth - mw - 16));
        var top = y + 10;
        if (top + mh > window.innerHeight - 104) top = y - mh - 10;
        top = Math.min(Math.max(12, top), Math.max(12, window.innerHeight - mh - 104));
        menu.style.left = left + "px";
        menu.style.top = top + "px";
        function onKey(e) {
          if (e.key === "Escape") { document.removeEventListener("keydown", onKey); closeLpMenu(); }
        }
        document.addEventListener("keydown", onKey);
        mask.addEventListener("click", function (e) {
          if (e.target === mask) { document.removeEventListener("keydown", onKey); closeLpMenu(); }
        });
        menu.querySelectorAll("[data-lp-idx]").forEach(function (b) {
          b.addEventListener("click", function () {
            var it = items[Number(b.getAttribute("data-lp-idx"))];
            document.removeEventListener("keydown", onKey);
            closeLpMenu();
            if (it && it.fn) it.fn();
          });
        });
      }
      function openAlertCard(html) {
        var mask = el('<div class="alert-mask" role="dialog" aria-modal="true"></div>');
        var card = el('<div class="alert-card"></div>');
        card.innerHTML = html;
        mask.appendChild(card);
        document.body.appendChild(mask);
        function close() {
          mask.classList.add("closing");
          window.setTimeout(function () { if (mask.parentNode) mask.parentNode.removeChild(mask); }, 180);
          document.removeEventListener("keydown", onKey);
        }
        function onKey(e) { if (e.key === "Escape") close(); }
        document.addEventListener("keydown", onKey);
        mask.addEventListener("click", function (e) { if (e.target === mask) close(); });
        return { mask: mask, card: card, close: close };
      }
      function openConfirm(opts) {
        var ui = openAlertCard(
          '<p class="alert-title">' + esc(opts.title) + "</p>" +
          (opts.body ? '<p class="alert-body">' + esc(opts.body) + "</p>" : "") +
          '<div class="alert-actions"><button type="button" data-act="cancel">取消</button>' +
          '<button type="button" data-act="ok" class="' + (opts.danger ? "danger" : "primary") + '">' +
          esc(opts.confirmLabel || "确定") + "</button></div>");
        ui.card.querySelector('[data-act="cancel"]').addEventListener("click", ui.close);
        ui.card.querySelector('[data-act="ok"]').addEventListener("click", function () {
          ui.close();
          if (opts.onConfirm) opts.onConfirm();
        });
      }
      function openTextPrompt(opts) {
        var ui = openAlertCard(
          '<p class="alert-title">' + esc(opts.title) + "</p>" +
          (opts.body ? '<p class="alert-body">' + esc(opts.body) + "</p>" : "") +
          '<input class="field-input" type="text" maxlength="' + (opts.maxLength || 40) +
          '" placeholder="' + esc(opts.placeholder || "") + '" value="' + esc(opts.value || "") + '">' +
          '<div class="alert-actions"><button type="button" data-act="cancel">取消</button>' +
          '<button type="button" data-act="ok" class="primary">' + esc(opts.confirmLabel || "保存") + "</button></div>");
        var input = ui.card.querySelector("input");
        function submit() {
          var v = input.value.trim();
          ui.close();
          if (opts.onSubmit) opts.onSubmit(v);
        }
        ui.card.querySelector('[data-act="cancel"]').addEventListener("click", ui.close);
        ui.card.querySelector('[data-act="ok"]').addEventListener("click", submit);
        input.addEventListener("keydown", function (e) { if (e.key === "Enter") submit(); });
        window.setTimeout(function () { input.focus(); input.select(); }, 60);
      }
      /* 选图做头像：居中裁方、缩到 256px、JPEG 压缩后回 dataURL
         存本机（几十 KB 内，不撑爆 localStorage 配额）。 */
      function pickAvatarImage(cb) {
        var input = document.createElement("input");
        input.type = "file";
        input.accept = "image/*";
        input.className = "sr-only";
        document.body.appendChild(input);
        input.addEventListener("change", function () {
          var f = input.files && input.files[0];
          if (input.parentNode) input.parentNode.removeChild(input);
          if (!f) return;
          var url = URL.createObjectURL(f);
          var img = new Image();
          img.onload = function () {
            try {
              var side = Math.min(img.naturalWidth, img.naturalHeight);
              var canvas = document.createElement("canvas");
              canvas.width = 256; canvas.height = 256;
              var ctx = canvas.getContext("2d");
              ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2,
                side, side, 0, 0, 256, 256);
              cb(canvas.toDataURL("image/jpeg", 0.85));
            } catch (e) { notify("这张图片处理失败，换一张 JPG 或 PNG 再试"); }
            URL.revokeObjectURL(url);
          };
          img.onerror = function () {
            URL.revokeObjectURL(url);
            notify("这张图片打不开，换一张 JPG 或 PNG 再试");
          };
          img.src = url;
        });
        input.click();
      }

      function shelfBookRef(book) {
        return { sourceId: book.sourceId, name: book.name, author: book.author, coverUrl: book.coverUrl, bookUrl: book.bookUrl, kind: book.kind, lastChapter: book.lastChapter, intro: book.intro, wordCount: book.wordCount, source: book.source, sing: book.sing, tab: book.tab, book_id: book.book_id };
      }
      /* 长按弹层「详情」走这里进详情/目录页。 */
      function openShelfBook(book) {
        navigate({ name: "book", ref: shelfBookRef(book) });
      }
      /* 书架点书直接进正文（2026-12-13 Zheng v1.35）：落到上次
         进度章，没读过从第一章，不经详情/目录页。目录缓存还在
         就直接进阅读器；缓存不在（只存最近一本）走 readerRestore
         后台补目录、补好无缝进同一章，等待期是阅读主题的加载
         画面而不是详情页。详情仍可长按弹层「详情」进。 */
      function openShelfBookToReader(book) {
        if (!book.bookUrl) { openShelfBook(book); return; }
        var ref = shelfBookRef(book);
        var progress = app.state.progress[book.key];
        var index = (progress && typeof progress.chapterIndex === "number" && progress.chapterIndex > 0)
          ? Math.floor(progress.chapterIndex) : 0;
        var cache = (typeof readDetailCacheFor === "function") ? readDetailCacheFor(book.key) : null;
        if (cache && Array.isArray(cache.chapters) && cache.chapters.length) {
          var info = Object.assign({}, cache.info || {});
          if (!info.name) info.name = book.name;
          if (!info.author) info.author = book.author;
          if (!info.tocUrl && book.tocUrl) info.tocUrl = book.tocUrl;
          openReader(ref, info, cache.chapters,
            Math.min(index, cache.chapters.length - 1));
          return;
        }
        navigate({ name: "readerRestore", ref: ref,
          info: { name: book.name, author: book.author, tocUrl: book.tocUrl },
          index: index, fromShelf: true });
      }
      /* 删书只改数据并落盘；进度不删，重新加入书架还能接着读。 */
      function removeShelfBook(key) {
        app.state.shelf = app.state.shelf.filter(function (b) { return b.key !== key; });
        save();
      }
      function confirmDeleteShelfBook(book, after) {
        openConfirm({
          title: "删除《" + book.name + "》？",
          body: "将从书架移除这本书，阅读进度会保留。",
          confirmLabel: "删除", danger: true,
          onConfirm: function () { removeShelfBook(book.key); if (after) after(); },
        });
      }
      function emptyStateHtml(iconName, t1, t2, btnLabel, btnIcon) {
        return '<div class="empty-state">' + icon(iconName, 36) +
          '<p class="t1">' + esc(t1) + '</p><p class="t2">' + esc(t2) + "</p>" +
          '<button type="button" class="btn-accent" data-act="go">' + (btnIcon ? icon(btnIcon, 17) : "") + esc(btnLabel) + "</button></div>";
      }

      /* ---------- 书架新排列（2026-12-13 参考截图） ----------
         只显示书架书籍一列到底：默认竖排列表卡片，右上三点
         菜单切换横排网格（选择存 settings.shelfStyle 持久化）；
         浏览记录整块去掉且不再保留（loadState 不再读入、
         recordHistory 不再记录）。长按封面弹底部毛玻璃大弹层。 */
      function shelfStyleOf() {
        return (app.state.settings && app.state.settings.shelfStyle === "grid") ? "grid" : "list";
      }
      function bookPct(book) {
        var pr = app.state.progress[book.key];
        if (!pr || !pr.totalChapters) return 0;
        return Math.max(0, Math.min(100, Math.round(((pr.chapterIndex + 1) / pr.totalChapters) * 100)));
      }
      function bookCurrentChapter(book) {
        var pr = app.state.progress[book.key];
        if (!pr) return "尚未开始阅读";
        return pr.chapterName || ("第 " + (pr.chapterIndex + 1) + " 章");
      }
      function shelfTagsHtml(book) {
        var tags = [];
        if (book.wordCount) tags.push(String(book.wordCount));
        String(book.kind || "").split(/[,，、\/]/).forEach(function (t) {
          t = t.trim();
          if (t && tags.indexOf(t) < 0) tags.push(t);
        });
        if (!tags.length) return "";
        return '<span class="shelf-tags">' + tags.slice(0, 5).map(function (t, i) {
          return '<span class="shelf-tag shelf-tag-c' + (i % 5) + '">' + esc(t) + "</span>";
        }).join("") + "</span>";
      }
      function shelfBarHtml(book) {
        return '<span class="shelf-bar"><span class="shelf-bar-fill" data-dyn="shelf-bar" data-book-key="' +
          esc(book.key) + '" style="width:' + bookPct(book) + '%"></span></span>';
      }
      /* 已缓存章数：正文三槽（当前/上一/下一章）里属于这本书的
         槽数；总章数取进度或目录清单。 */
      function bookCacheInfo(book) {
        var cached = 0;
        ["novelreader.readerText", "novelreader.prevText", "novelreader.nextText"].forEach(function (slot) {
          var raws = [];
          try { raws.push(window.localStorage.getItem(slot)); } catch (e) { /* 忽略 */ }
          raws.push(sessionGet(slot));
          for (var i = 0; i < raws.length; i++) {
            try {
              var ct = JSON.parse(raws[i] || "null");
              if (ct && ct.key === book.key && typeof ct.text === "string" && ct.text) { cached++; break; }
            } catch (e) { /* 槽损坏不算缓存 */ }
          }
        });
        var pr = app.state.progress[book.key];
        var total = (pr && pr.totalChapters) || 0;
        if (!total && typeof tocManifestFor === "function") {
          var mf = tocManifestFor(book.key);
          if (mf) total = mf.n;
        }
        return { cached: cached, total: total };
      }
      /* 清除这本书的目录/正文缓存：详情缓存、分片目录、
         readerChapters、正文三槽、目录种子，只清属于这本书的，
         不动书架条目和阅读进度。 */
      function clearBookCache(book) {
        var removed = 0;
        function removeIfKey(store, storageKey) {
          try {
            var raw = store.getItem(storageKey);
            if (raw && raw.indexOf(JSON.stringify(book.key)) >= 0) {
              store.removeItem(storageKey);
              removed++;
            }
          } catch (e) { /* 忽略 */ }
        }
        removeIfKey(window.localStorage, DETAIL_CACHE_KEY);
        removeIfKey(window.sessionStorage, "novelreader.detailCache");
        removeIfKey(window.sessionStorage, DETAIL_CACHE_KEY);
        removeIfKey(window.localStorage, "novelreader.readerChapters");
        removeIfKey(window.sessionStorage, "novelreader.readerChapters");
        ["novelreader.readerText", "novelreader.prevText", "novelreader.nextText"].forEach(function (slot) {
          removeIfKey(window.localStorage, slot);
          removeIfKey(window.sessionStorage, slot);
        });
        if (typeof tocManifestRead === "function") {
          var mf = tocManifestRead();
          if (mf && mf.key === book.key) {
            try {
              for (var i = 0; i < mf.shards; i++) {
                window.localStorage.removeItem(tocShardKey(mf.gen, i));
              }
              window.localStorage.removeItem(tocManifestKey());
              removed++;
            } catch (e) { /* 忽略 */ }
          }
        }
        if (typeof detailMemCache !== "undefined" && detailMemCache && detailMemCache.key === book.key) {
          detailMemCache = null;
          removed++;
        }
        if (book.tocUrl && window.__clearTocFetchCache) {
          try { window.__clearTocFetchCache(book.tocUrl); } catch (e) { /* 忽略 */ }
        }
        return removed;
      }
      /* 刷新目录：真跑 bookInfo + toc（fresh 跳过种子），目录
         落盘后更新书架条目的最新章/字数/分类与总章数。 */
      var shelfTocBusyKey = "";
      async function refreshBookToc(book, after) {
        if (shelfTocBusyKey) { notify("正在刷新目录，稍等一下"); return; }
        if (!storedOf(book.sourceId)) { notify("这本书的书源已不在书源列表里，刷不了目录"); return; }
        shelfTocBusyKey = book.key;
        notify("正在刷新《" + book.name + "》目录…");
        try {
          var opts = { timeoutMs: 120000, priority: true, fresh: true };
          var outcome = await run(book.sourceId, "bookInfo",
            { bookUrl: book.bookUrl, book: { name: book.name, author: book.author, bookUrl: book.bookUrl, source: book.source, sing: book.sing, tab: book.tab, book_id: book.book_id } }, opts);
          var info = outcome.value || {};
          var chapters = [];
          if (info.tocUrl) {
            var tocOutcome = await run(book.sourceId, "toc",
              { tocUrl: info.tocUrl, book: { name: info.name || book.name, author: info.author || book.author, bookUrl: book.bookUrl, tocUrl: info.tocUrl, source: book.source, sing: book.sing, tab: book.tab, book_id: book.book_id } }, opts);
            chapters = (tocOutcome.value && tocOutcome.value.chapters) || [];
          }
          if (chapters.length) writeDetailCacheFor(book.key, info, chapters, "");
          var entry = null;
          app.state.shelf.forEach(function (b) { if (b.key === book.key) entry = b; });
          if (entry) {
            if (info.lastChapter) entry.lastChapter = info.lastChapter;
            if (info.kind) entry.kind = info.kind;
            if (info.wordCount) entry.wordCount = info.wordCount;
            if (info.coverUrl) entry.coverUrl = info.coverUrl;
            if (info.tocUrl) entry.tocUrl = info.tocUrl;
            var pr = app.state.progress[book.key];
            if (pr && chapters.length) pr.totalChapters = chapters.length;
            save();
          }
          notify(chapters.length ? ("目录已刷新，共 " + chapters.length + " 章") : "目录刷新完成，但没拿到章节");
          if (after) after();
        } catch (e) {
          notify("刷新目录失败：" + (e instanceof Error ? e.message : String(e)), true);
        } finally {
          shelfTocBusyKey = "";
        }
      }
      /* 换源（2026-12-13 Zheng 纠正语义）：长按弹层点换源 =
         搜索全部已启用书源，看别的平台有没有这本书。逐源
         搜索、逐源出结果（聚合源内部多平台逐条列出、标平台），
         失败标原因不阻塞其它源，可取消，单源超时 60 秒；
         点一条切换过去，进度按章节名匹配带过去（匹配不到按
         章节序号），旧目录缓存失效、新目录重取落盘。当前源/
         平台那条标「当前」。 */
      function sourceSwitchNorm(s) {
        return String(s || "").toLowerCase()
          .replace(/[\s　·・:：,，.。!！?？'"“”‘’《》〈〉【】\[\]()（）\-—_~～\/\\|]/g, "");
      }
      function sourceSwitchAuthorNorm(s) {
        return sourceSwitchNorm(String(s || "").replace(/^\s*作者\s*[:：]?\s*/, "")
          .replace(/\s*(编著|著|作品)\s*$/, ""));
      }
      function sourceSwitchPlatformOf(hit) {
        var platform = String(hit.source || hit.platform || hit.source_name || hit.sourceName || "").trim();
        var latest = String(hit.lastChapter || hit.latestChapter || "").trim();
        if (!platform && latest.indexOf(" · ") > 0) platform = latest.split(" · ")[0].trim();
        if (platform && latest.indexOf(platform + " · ") === 0) {
          latest = latest.slice(platform.length + 3).trim();
        }
        var status = String(hit.status || hit.state || "").trim();
        if (!status) {
          var m = String(hit.kind || "").match(/已完结|完结|连载中|连载|更新中/);
          if (m) status = m[0];
        }
        return { platform: platform, latest: latest, status: status };
      }
      function sourceSwitchIsCurrent(book, stored, hit) {
        if (stored.id !== book.sourceId) return false;
        if (hit.bookUrl && book.bookUrl && hit.bookUrl === book.bookUrl) return true;
        return hit.book_id != null && hit.book_id !== "" &&
          book.book_id != null && book.book_id !== "" &&
          String(hit.book_id) === String(book.book_id) &&
          String(hit.sing || "") === String(book.sing || "") &&
          String(hit.source || "") === String(book.source || "");
      }
      function sourceSwitchChapterNo(name) {
        var s = String(name || "");
        var m = s.match(/第\s*(\d+)\s*[章回节]/) || s.match(/^\s*(\d+)\s*[.、:：\s]/);
        return m ? Number(m[1]) : 0;
      }
      function sourceSwitchChapterIndex(chapters, progress) {
        if (!chapters.length) return 0;
        if (!progress) return 0;
        var target = String(progress.chapterName || "");
        var stripNo = function (s) {
          return sourceSwitchNorm(String(s || "")
            .replace(/^\s*第\s*[0-9一二三四五六七八九十百千万零]+\s*[章回节卷部篇]\s*[:：.、-]?\s*/, "")
            .replace(/^\s*\d+\s*[.、:：-]\s*/, ""));
        };
        var full = sourceSwitchNorm(target), stripped = stripNo(target);
        var i, ch;
        if (full) {
          for (i = 0; i < chapters.length; i++) {
            ch = chapters[i];
            if (ch && !ch.isVolume && sourceSwitchNorm(ch.name) === full) return i;
          }
        }
        if (stripped) {
          for (i = 0; i < chapters.length; i++) {
            ch = chapters[i];
            if (ch && !ch.isVolume && stripNo(ch.name) === stripped) return i;
          }
        }
        var no = sourceSwitchChapterNo(target);
        if (no) {
          for (i = 0; i < chapters.length; i++) {
            ch = chapters[i];
            if (ch && !ch.isVolume && sourceSwitchChapterNo(ch.name) === no) return i;
          }
        }
        var idx = Number(progress.chapterIndex) || 0;
        return Math.max(0, Math.min(chapters.length - 1, idx));
      }
      function sourceSwitchTimeout(promise, ms, label) {
        return Promise.race([promise, new Promise(function (resolve, reject) {
          window.setTimeout(function () { reject(new Error(label)); }, ms);
        })]);
      }
      async function switchBookSource(book, after) {
        var sources = app.state.sources.filter(function (s) { return s.enabled; })
          .slice().sort(function (a, b) {
            return (b.id === book.sourceId ? 1 : 0) - (a.id === book.sourceId ? 1 : 0);
          });
        if (!sources.length) {
          notify("没有已启用的书源。先在「我的 → 书源管理」启用或导入书源，再回来换源。", true);
          return;
        }
        var oldMask = document.querySelector(".source-switch-mask");
        if (oldMask && oldMask.parentNode) oldMask.parentNode.removeChild(oldMask);
        var curStored = storedOf(book.sourceId);
        var curLabel = (curStored ? sourceDisplayName(curStored) : "书源已删除") +
          (book.source ? " · " + book.source : "");
        var mask = el('<div class="source-switch-mask" role="dialog" aria-modal="true" aria-label="换源"></div>');
        var sheet = el('<div class="source-switch-sheet animate-sheet-up"></div>');
        sheet.innerHTML =
          '<div class="sheet-grab" aria-hidden="true"></div>' +
          '<div class="sheet-head"><h2>换源</h2>' +
            '<button type="button" class="sheet-close" data-act="close" aria-label="关闭换源">' + icon("x", 19) + "</button></div>" +
          '<p class="source-switch-sub">《' + esc(book.name) + "》" +
            (book.author ? " · " + esc(book.author) : "") + " · 当前：" + esc(curLabel) + "</p>" +
          '<div class="source-switch-status"><span data-role="status"></span>' +
            '<button type="button" class="source-switch-cancel" data-act="cancel">取消搜索</button></div>' +
          '<div class="source-switch-list" data-role="list"></div>';
        mask.appendChild(sheet);
        document.body.appendChild(mask);
        var statusEl = sheet.querySelector('[data-role="status"]');
        var cancelBtn = sheet.querySelector('[data-act="cancel"]');
        var listEl = sheet.querySelector('[data-role="list"]');
        var state = { cancelled: false, switching: false, done: 0, found: 0 };
        var groups = sources.map(function (stored) {
          var g = el('<section class="source-switch-group">' +
            '<div class="source-switch-group-head"><span class="source-switch-group-name">' +
              esc(sourceDisplayName(stored)) + '</span>' +
              '<span class="source-switch-group-state" data-role="gstate">等待搜索</span></div>' +
            '<div data-role="gbody"></div></section>');
          listEl.appendChild(g);
          return { stored: stored, stateEl: g.querySelector('[data-role="gstate"]'),
            bodyEl: g.querySelector('[data-role="gbody"]') };
        });
        function setStatus(html) { statusEl.innerHTML = html; }
        function searchingStatus() {
          setStatus('<span class="disc-spinner" aria-hidden="true" style="display:inline-block;vertical-align:-3px;margin-right:7px"></span>' +
            "正在搜索全部书源（" + state.done + "/" + sources.length + "）· 已找到 " + state.found +
            " 条，点一条切换过去");
        }
        function closeSheet() {
          document.removeEventListener("keydown", onKey);
          mask.classList.add("closing");
          window.setTimeout(function () { if (mask.parentNode) mask.parentNode.removeChild(mask); }, sheetCloseDelay());
        }
        function requestClose() {
          if (state.switching) { notify("正在切换，稍等一下"); return; }
          state.cancelled = true;
          closeSheet();
        }
        function onKey(e) { if (e.key === "Escape") requestClose(); }
        document.addEventListener("keydown", onKey);
        mask.addEventListener("click", function (e) { if (e.target === mask) requestClose(); });
        sheet.querySelector('[data-act="close"]').addEventListener("click", requestClose);
        cancelBtn.addEventListener("click", function () {
          if (state.switching || state.cancelled) return;
          state.cancelled = true;
          cancelBtn.disabled = true;
          cancelBtn.textContent = "已取消";
          setStatus("已取消搜索" + (state.found ? "，已找到的 " + state.found + " 条仍可点选切换" : ""));
          groups.forEach(function (g) {
            if (g.stateEl.textContent === "等待搜索") g.stateEl.textContent = "未搜索";
          });
        });
        function setRowsDisabled(disabled) {
          sheet.querySelectorAll(".source-switch-row").forEach(function (r) {
            if (r.getAttribute("data-current") === "1") return;
            r.disabled = disabled;
          });
        }
        async function doSwitch(stored, hit, rowBtn) {
          if (state.switching) return;
          state.switching = true;
          state.cancelled = true;
          cancelBtn.disabled = true;
          setRowsDisabled(true);
          var meta = sourceSwitchPlatformOf(hit);
          var destLabel = meta.platform || sourceDisplayName(stored);
          setStatus('<span class="disc-spinner" aria-hidden="true" style="display:inline-block;vertical-align:-3px;margin-right:7px"></span>' +
            "正在切换到「" + esc(destLabel) + "」，取目录匹配阅读进度…");
          try {
            var opts = { timeoutMs: 120000, priority: true, fresh: true };
            var infoOutcome = await sourceSwitchTimeout(run(stored.id, "bookInfo",
              { bookUrl: hit.bookUrl, book: { name: hit.name, author: hit.author, bookUrl: hit.bookUrl,
                source: hit.source, sing: hit.sing, tab: hit.tab, book_id: hit.book_id } }, opts),
              120000, "取书籍信息超时");
            var info = infoOutcome.value || {};
            var chapters = [];
            var tocUrl = info.tocUrl || hit.tocUrl || "";
            if (tocUrl) {
              var tocOutcome = await sourceSwitchTimeout(run(stored.id, "toc",
                { tocUrl: tocUrl, book: { name: info.name || hit.name, author: info.author || hit.author,
                  bookUrl: hit.bookUrl, tocUrl: tocUrl, source: hit.source, sing: hit.sing,
                  tab: hit.tab, book_id: hit.book_id } }, opts),
                120000, "取目录超时");
              chapters = (tocOutcome.value && tocOutcome.value.chapters) || [];
            }
            var entry = null;
            app.state.shelf.forEach(function (b) { if (b.key === book.key) entry = b; });
            if (!entry) throw new Error("这本书已不在书架上");
            var oldKey = entry.key;
            var oldTocUrl = entry.tocUrl;
            var oldProgress = app.state.progress[oldKey];
            var newKey = bookKey(stored.id, hit.bookUrl);
            var matched = chapters.length
              ? sourceSwitchChapterIndex(chapters, oldProgress)
              : (oldProgress ? (Number(oldProgress.chapterIndex) || 0) : 0);
            /* 旧目录/正文缓存失效；新 key 上若有旧缓存也清掉，
               随后把刚取到的新目录落盘，不串旧源目录。 */
            clearBookCache({ key: oldKey, tocUrl: oldTocUrl });
            if (newKey !== oldKey) clearBookCache({ key: newKey, tocUrl: tocUrl });
            var duplicate = null;
            app.state.shelf.forEach(function (b) { if (b.key === newKey && b !== entry) duplicate = b; });
            var target = duplicate || entry;
            if (duplicate) {
              app.state.shelf = app.state.shelf.filter(function (b) { return b !== entry; });
            }
            target.key = newKey;
            target.sourceId = stored.id;
            target.name = info.name || hit.name || target.name;
            target.author = info.author || hit.author || target.author;
            target.coverUrl = info.coverUrl || hit.coverUrl || target.coverUrl;
            target.bookUrl = hit.bookUrl;
            target.tocUrl = tocUrl;
            target.kind = info.kind || hit.kind || target.kind;
            target.lastChapter = info.lastChapter || hit.lastChapter || target.lastChapter;
            target.intro = info.intro || hit.intro || target.intro;
            target.wordCount = info.wordCount || hit.wordCount || target.wordCount;
            target.source = hit.source; target.sing = hit.sing;
            target.tab = hit.tab; target.book_id = hit.book_id;
            if (oldProgress) {
              app.state.progress[newKey] = {
                chapterIndex: matched,
                chapterName: (chapters[matched] && chapters[matched].name) || oldProgress.chapterName || "",
                scrollRatio: (chapters.length && matched !== (Number(oldProgress.chapterIndex) || 0))
                  ? 0 : (oldProgress.scrollRatio || 0),
                updatedAt: Date.now(),
                totalChapters: chapters.length || oldProgress.totalChapters || 0,
              };
            }
            save();
            if (chapters.length) writeDetailCacheFor(newKey, info, chapters, "");
            closeSheet();
            notify("已换到「" + destLabel + "」" +
              (oldProgress && chapters[matched]
                ? "，进度带到 " + (chapters[matched].name || ("第 " + (matched + 1) + " 章"))
                : "，目录已重新加载") + "。");
            if (after) after();
          } catch (e) {
            state.switching = false;
            setRowsDisabled(false);
            var msg = e instanceof Error ? e.message : String(e);
            setStatus("切换失败：" + esc(msg) + "。可以点其它条再试。");
            notify("换源失败：" + msg, true);
          }
        }
        function renderHits(group, hits, excluded) {
          group.bodyEl.innerHTML = "";
          if (!hits.length) {
            group.bodyEl.appendChild(el('<p class="source-switch-empty">没找到《' + esc(book.name) +
              "》同名同作者的书" + (excluded ? "（另有 " + excluded + " 条同名但作者不同）" : "") + "。</p>"));
            return;
          }
          hits.forEach(function (hit) {
            var meta = sourceSwitchPlatformOf(hit);
            var current = sourceSwitchIsCurrent(book, group.stored, hit);
            var tags = [];
            if (meta.platform) tags.push(meta.platform);
            if (hit.wordCount) tags.push(String(hit.wordCount));
            if (meta.status) tags.push(meta.status);
            else if (hit.kind) tags.push(String(hit.kind).split(/[,，、\/]/)[0].trim());
            var row = el('<button type="button" class="source-switch-row"' +
              (current ? ' data-current="1" disabled' : "") + ">" +
              coverHtml(hit.coverUrl, hit.name || book.name,
                "height:64px;width:48px;flex-shrink:0;border-radius:8px;box-shadow:0 2px 8px rgba(0,0,0,.16)", "", false) +
              '<span class="source-switch-meta">' +
                '<span class="source-switch-namerow"><span class="source-switch-name">' +
                  esc(hit.name || book.name) + "</span>" +
                  (current ? '<span class="source-switch-current">当前</span>' : "") + "</span>" +
                '<span class="source-switch-line">' + esc(hit.author || book.author || "未知作者") +
                  " · " + esc(sourceDisplayName(group.stored)) +
                  (meta.platform && meta.platform !== sourceDisplayName(group.stored)
                    ? " · " + esc(meta.platform) : "") + "</span>" +
                (meta.latest
                  ? '<span class="source-switch-line">最新：' + esc(meta.latest) + "</span>" : "") +
                (tags.length
                  ? '<span class="source-switch-tags">' + tags.filter(Boolean).slice(0, 4).map(function (t, i) {
                      return '<span class="shelf-tag shelf-tag-c' + (i % 5) + '">' + esc(t) + "</span>";
                    }).join("") + "</span>"
                  : "") +
              "</span>" +
              (current ? "" : icon("chevronRight", 17)) +
              "</button>");
            if (!current) {
              row.addEventListener("click", function () { void doSwitch(group.stored, hit, row); });
            }
            group.bodyEl.appendChild(row);
          });
        }
        searchingStatus();
        for (var gi = 0; gi < groups.length; gi++) {
          if (state.cancelled) break;
          var group = groups[gi];
          group.stateEl.classList.remove("err");
          group.stateEl.innerHTML = '<span class="disc-spinner" aria-hidden="true" style="display:inline-block;vertical-align:-3px;margin-right:6px"></span>搜索中';
          try {
            var outcome = await sourceSwitchTimeout(
              run(group.stored.id, "search", { key: book.name, page: 1 },
                { timeoutMs: 60000, fresh: true }),
              60000, "搜索超时（60 秒）");
            if (state.cancelled) break;
            var books = (outcome.value && outcome.value.books) || [];
            var nameNorm = sourceSwitchNorm(book.name);
            var authorNorm = sourceSwitchAuthorNorm(book.author);
            var excluded = 0;
            var hits = books.filter(function (b) {
              if (!b || sourceSwitchNorm(b.name) !== nameNorm) return false;
              if (!(b.bookUrl || (b.book_id != null && b.book_id !== "") || b.sing)) return false;
              var ba = sourceSwitchAuthorNorm(b.author);
              if (authorNorm && ba && ba !== authorNorm) { excluded++; return false; }
              return true;
            });
            hits.sort(function (a, b) {
              var ca = sourceSwitchIsCurrent(book, group.stored, a) ? 0 : 1;
              var cb = sourceSwitchIsCurrent(book, group.stored, b) ? 0 : 1;
              if (ca !== cb) return ca - cb;
              var aa = sourceSwitchAuthorNorm(a.author) === authorNorm ? 0 : 1;
              var ab = sourceSwitchAuthorNorm(b.author) === authorNorm ? 0 : 1;
              return aa - ab;
            });
            state.found += hits.length;
            group.stateEl.textContent = hits.length ? hits.length + " 条" : "没找到";
            renderHits(group, hits, excluded);
          } catch (e) {
            if (state.cancelled) break;
            group.stateEl.textContent = "失败";
            group.stateEl.classList.add("err");
            group.bodyEl.innerHTML = "";
            group.bodyEl.appendChild(el('<p class="source-switch-empty">这个书源搜索失败：' +
              esc(e instanceof Error ? e.message : String(e)) + "。其它书源继续搜。</p>"));
          }
          state.done++;
          if (!state.cancelled) searchingStatus();
        }
        if (!state.cancelled && !state.switching) {
          cancelBtn.style.display = "none";
          setStatus(state.found
            ? "搜索完成：共 " + state.found + " 条，点一条切换过去，进度按章节名带过去"
            : "全部书源都搜过了，没有别的平台有这本书");
        }
      }
      /* 长按书籍底部大弹层：书头卡 + 一行六个真能用的操作
         （置顶/详情/换源/刷新目录/清除缓存/删除）+ 缓存/
         配置登录行。文本/音频/漫画分段和换封面等用不上的
         功能不摆出来（2026-12-13 Zheng 要求只留能用的）。 */
      function openBookSheet(book, after) {
        var old = document.querySelector(".book-sheet-mask");
        if (old && old.parentNode) old.parentNode.removeChild(old);
        var stored = storedOf(book.sourceId);
        var cache = bookCacheInfo(book);
        var pinned = !!book.pinnedAt;
        var actions = [
          { icon: "pin", label: pinned ? "取消置顶" : "置顶", color: "#f07d1a", fn: function () {
            var entry = null;
            app.state.shelf.forEach(function (b) { if (b.key === book.key) entry = b; });
            if (entry) {
              if (entry.pinnedAt) delete entry.pinnedAt;
              else entry.pinnedAt = Date.now();
              save();
              notify(entry.pinnedAt ? "已置顶" : "已取消置顶");
            }
            close();
            if (after) after();
          } },
          { icon: "info", label: "详情", color: "#0a84ff", fn: function () { close(); openShelfBook(book); } },
          { icon: "refresh", label: "换源", color: "#a259e6", fn: function () { close(); void switchBookSource(book, after); } },
          { icon: "refresh", label: "刷新目录", color: "#34c759", fn: function () { close(); void refreshBookToc(book, after); } },
          { icon: "squareX", label: "清除缓存", color: "#ff6482", fn: function () {
            close();
            openConfirm({
              title: "清除《" + book.name + "》的缓存？",
              body: "将删掉这本书已缓存的目录和正文，阅读进度保留，下次打开重新加载。",
              confirmLabel: "清除", danger: true,
              onConfirm: function () {
                clearBookCache(book);
                notify("已清除这本书的目录和正文缓存");
                if (after) after();
              },
            });
          } },
          { icon: "trash", label: "删除", color: "#ff3b30", fn: function () {
            close();
            confirmDeleteShelfBook(book, function () { if (after) after(); });
          } },
        ];
        var mask = el('<div class="book-sheet-mask" role="dialog" aria-modal="true" aria-label="' + esc(book.name) + '"></div>');
        var sheet = el('<div class="book-sheet animate-sheet-up"></div>');
        sheet.innerHTML =
          '<div class="sheet-grab" aria-hidden="true"></div>' +
          '<div class="book-sheet-head">' +
            coverHtml(book.coverUrl, book.name, "height:96px;width:72px;flex-shrink:0;border-radius:10px;box-shadow:0 2px 8px rgba(0,0,0,.18)", "", true) +
            '<div class="book-sheet-meta">' +
              '<p class="book-sheet-name">' + esc(book.name) + "</p>" +
              '<p class="book-sheet-line">' + esc(book.author || "未知作者") + "</p>" +
              '<p class="book-sheet-line">' + icon("library", 14) + "<span>" +
                esc(stored ? sourceDisplayName(stored) : "书源已删除") + "</span></p>" +
              '<p class="book-sheet-line"><span class="book-sheet-pct">' + bookPct(book) + "%</span><span>· " +
                esc(bookCurrentChapter(book)) + "</span></p>" +
            "</div></div>" +
          '<div class="book-sheet-actions">' +
            actions.map(function (a, i) {
              return '<button type="button" class="book-sheet-act" data-act-idx="' + i + '">' +
                '<span class="book-sheet-act-ic" style="color:' + a.color + ";background:color-mix(in srgb, " + a.color + ' 14%, transparent)">' +
                icon(a.icon, 21, 1.9) + "</span><span>" + esc(a.label) + "</span></button>";
            }).join("") + "</div>" +
          '<div class="book-sheet-rows">' +
            '<button type="button" class="book-sheet-row" data-row="cache">' +
              '<span class="book-sheet-row-ic" style="color:#0a84ff">' + icon("download", 20) + "</span>" +
              '<span class="book-sheet-row-label">缓存</span>' +
              '<span class="book-sheet-row-sub">已缓存 ' + cache.cached + (cache.total ? "/" + cache.total.toLocaleString() : "") + "</span>" +
              icon("chevronRight", 17) + "</button>" +
            '<button type="button" class="book-sheet-row" data-row="login">' +
              '<span class="book-sheet-row-ic" style="color:#ff3b30">' + icon("userRound", 20) + "</span>" +
              '<span class="book-sheet-row-label">配置登录</span>' +
              icon("chevronRight", 17) + "</button>" +
          "</div>";
        mask.appendChild(sheet);
        document.body.appendChild(mask);
        function close() {
          document.removeEventListener("keydown", onKey);
          mask.classList.add("closing");
          window.setTimeout(function () { if (mask.parentNode) mask.parentNode.removeChild(mask); }, sheetCloseDelay());
        }
        function onKey(e) { if (e.key === "Escape") close(); }
        document.addEventListener("keydown", onKey);
        mask.addEventListener("click", function (e) { if (e.target === mask) close(); });
        sheet.querySelectorAll("[data-act-idx]").forEach(function (b) {
          b.addEventListener("click", function () {
            var a = actions[Number(b.getAttribute("data-act-idx"))];
            if (a) a.fn();
          });
        });
        sheet.querySelector('[data-row="cache"]').addEventListener("click", function () {
          var a = actions.filter(function (x) { return x.label === "清除缓存"; })[0];
          if (a) a.fn();
        });
        sheet.querySelector('[data-row="login"]').addEventListener("click", function () {
          close();
          if (stored) openLoginSheet(book.sourceId);
          else notify("这本书的书源已删除，没法配置登录。先换源或重新导入书源。", true);
        });
      }
      /* 右上三点菜单（参考截图）：切换网格/列表 + 导入书籍，
         毛玻璃浮层锚定在右上角，点外部关闭。 */
      function openShelfMenu(style, onToggleStyle, onImport) {
        var old = document.querySelector(".shelf-menu-mask");
        if (old && old.parentNode) old.parentNode.removeChild(old);
        var mask = el('<div class="shelf-menu-mask"></div>');
        var menu = el('<div class="shelf-menu" role="menu"></div>');
        menu.innerHTML =
          '<button type="button" role="menuitem" data-menu="style">' +
            icon(style === "grid" ? "list" : "layoutGrid", 21) +
            "<span>" + (style === "grid" ? "切换列表" : "切换网格") + "</span></button>" +
          '<button type="button" role="menuitem" data-menu="import">' +
            icon("plus", 21) + "<span>导入书籍</span></button>";
        mask.appendChild(menu);
        document.body.appendChild(mask);
        function close() {
          document.removeEventListener("keydown", onKey);
          mask.classList.add("closing");
          window.setTimeout(function () { if (mask.parentNode) mask.parentNode.removeChild(mask); }, 160);
        }
        function onKey(e) { if (e.key === "Escape") close(); }
        document.addEventListener("keydown", onKey);
        mask.addEventListener("click", function (e) { if (e.target === mask) close(); });
        menu.querySelector('[data-menu="style"]').addEventListener("click", function () { close(); onToggleStyle(); });
        menu.querySelector('[data-menu="import"]').addEventListener("click", function () { close(); onImport(); });
      }

      function renderShelf() {
        var renderSeq = ++shelfRenderSeq;
        var st = app.state;
        /* 浏览记录不再保留：旧存档里残留的进来就清掉落盘。 */
        if (st.history && st.history.length) { st.history = []; save(); }
        var style = shelfStyleOf();
        var wrap = el('<div class="page shelf-page"></div>');
        var editing = !!shelfUi.editing;
        wrap.innerHTML =
          '<div class="shelf-top">' +
            '<button type="button" class="shelf-circle-btn" data-act="edit" aria-label="' +
              (editing ? "完成编辑" : "编辑书架") + '">' +
              (editing ? icon("check", 20) : icon("pencil", 19)) + "</button>" +
            '<h1 class="shelf-top-title">全部</h1>' +
            '<button type="button" class="shelf-circle-btn" data-act="menu" aria-label="书架菜单">' +
              icon("ellipsis", 22) + "</button>" +
          "</div>" +
          '<label class="search-box shelf-search">' + icon("search", 19) +
            '<span class="sr-only">搜索书名或作者</span>' +
            '<input type="text" placeholder="搜索书名或作者" value="' + esc(shelfUi.query || "") + '"></label>' +
          '<div data-role="shelf-body"></div>';
        var bodyBox = wrap.querySelector('[data-role="shelf-body"]');
        var searchInput = wrap.querySelector(".shelf-search input");

        /* 书架排序：置顶在前，其次最近阅读，再按加入时间。 */
        function sortedBooks() {
          return st.shelf.slice().sort(function (a, b) {
            var pinDiff = (b.pinnedAt || 0) - (a.pinnedAt || 0);
            if (pinDiff) return pinDiff;
            var pa = (st.progress[a.key] || {}).updatedAt || 0;
            var pb = (st.progress[b.key] || {}).updatedAt || 0;
            return pb - pa || (b.addedAt || 0) - (a.addedAt || 0);
          });
        }
        var eagerLeft = 9;
        var deferredCells = [];
        function cellWrap(book, innerHtml, btnClass) {
          var eager = eagerLeft > 0;
          if (eager) eagerLeft--;
          var cell = el('<div class="shelf-cell lp-target" data-shelf-key="' + esc(book.key) + '">' +
            '<button type="button" class="' + btnClass + '">' + innerHtml(eager) + "</button>" +
            (editing
              ? '<button type="button" class="shelf-del-badge" aria-label="删除《' + esc(book.name) + '》">' + icon("minus", 16, 2.6) + "</button>"
              : "") + "</div>");
          cell.querySelector("." + btnClass).addEventListener("click", function () {
            if (editing) return;
            openShelfBookToReader(book);
          });
          var badge = cell.querySelector(".shelf-del-badge");
          if (badge) {
            badge.addEventListener("click", function (e) {
              e.stopPropagation();
              confirmDeleteShelfBook(book, function () { show(); });
            });
          }
          attachLongPress(cell, function () {
            if (editing) return;
            openBookSheet(book, function () { show(); });
          });
          return cell;
        }
        function listCell(book) {
          return cellWrap(book, function (eager) {
            return coverHtml(book.coverUrl, book.name,
                "height:96px;width:72px;flex-shrink:0;border-radius:8px;box-shadow:0 2px 6px rgba(0,0,0,.16)", "", eager) +
              '<span class="shelf-card-meta"><span class="shelf-card-scroll">' +
                '<span class="shelf-card-namerow"><span class="shelf-card-name">' + esc(book.name) + "</span>" +
                '<span class="shelf-pct" data-dyn="shelf-pct" data-book-key="' + esc(book.key) + '">' + bookPct(book) + "%</span></span>" +
                '<span class="shelf-card-author">' + esc(book.author || "未知作者") + "</span>" +
                '<span class="shelf-card-line">' + icon("bookmark", 12) +
                  '<span data-dyn="shelf-chapter" data-book-key="' + esc(book.key) + '">' + esc(bookCurrentChapter(book)) + "</span></span>" +
                (book.lastChapter
                  ? '<span class="shelf-card-line">' + icon("circleArrowUp", 12) + "<span>" + esc(book.lastChapter) + "</span></span>"
                  : "") +
                shelfTagsHtml(book) +
                "</span>" + shelfBarHtml(book) +
              "</span>";
          }, "shelf-card");
        }
        function gridCell(book) {
          return cellWrap(book, function (eager) {
            return coverHtml(book.coverUrl, book.name,
                "aspect-ratio:3/4;width:100%;border-radius:12px;box-shadow:0 2px 10px rgba(0,0,0,.16)", "", eager) +
              '<span class="shelf-grid-name">' + esc(book.name) + "</span>" +
              '<span class="shelf-grid-author">' + esc(book.author || "未知作者") + "</span>" +
              shelfBarHtml(book);
          }, "shelf-grid-book");
        }
        function paintBody() {
          deferredCells = [];
          eagerLeft = 9;
          bodyBox.innerHTML = "";
          if (!st.shelf.length) {
            var noSrc = st.sources.length === 0;
            var box = el(noSrc
              ? emptyStateHtml("bookOpen", "还没有书源，书架是空的", "X说不自带书源，先去「我的」导入你自己的书源，再去发现页找书加入书架。", "去导入书源", "")
              : emptyStateHtml("bookOpen", "书架还是空的", "去发现页挑一本书，点进详情就能加入书架。", "去发现页", "compass"));
            box.querySelector('[data-act="go"]').addEventListener("click", function () { goTab(noSrc ? "mine" : "discover"); });
            bodyBox.appendChild(box);
            return;
          }
          var q = String(shelfUi.query || "").trim().toLowerCase();
          var books = sortedBooks().filter(function (b) {
            if (!q) return true;
            return String(b.name || "").toLowerCase().indexOf(q) >= 0 ||
              String(b.author || "").toLowerCase().indexOf(q) >= 0;
          });
          if (!books.length) {
            bodyBox.appendChild(el('<p class="shelf-no-result">书架里没有「' + esc(shelfUi.query) + '」，换个书名或作者试试。</p>'));
            return;
          }
          var list = el('<div class="' + (style === "grid" ? "shelf-grid" : "shelf-list") + '"></div>');
          bodyBox.appendChild(list);
          var syncCount = style === "grid" ? 12 : 10;
          books.forEach(function (book, i) {
            var make = function () { return style === "grid" ? gridCell(book) : listCell(book); };
            if (i < syncCount) list.appendChild(make());
            else deferredCells.push(function () { list.appendChild(make()); });
          });
          if (deferredCells.length) {
            var stepDeferred = function () {
              if (renderSeq !== shelfRenderSeq) return;
              var n = Math.min(24, deferredCells.length);
              for (var i = 0; i < n; i++) deferredCells.shift()();
              if (deferredCells.length) requestAnimationFrame(stepDeferred);
            };
            requestAnimationFrame(stepDeferred);
          }
        }
        paintBody();

        searchInput.addEventListener("input", function () {
          shelfUi.query = searchInput.value;
          paintBody();
        });
        wrap.querySelector('[data-act="edit"]').addEventListener("click", function () {
          shelfUi.editing = !shelfUi.editing;
          show();
        });
        wrap.querySelector('[data-act="menu"]').addEventListener("click", function () {
          openShelfMenu(style, function () {
            if (!st.settings) st.settings = {};
            st.settings.shelfStyle = style === "grid" ? "list" : "grid";
            save();
            show();
          }, function () {
            notify("先导入书源，再去发现页把书加入书架。");
            navigate({ name: "sources" });
          });
        });
        return wrap;
      }

      function renderFavorites() {
        var st = app.state;
        var books = st.shelf.slice().sort(function (a, b) { return b.addedAt - a.addedAt; });
        if (!books.length) {
          var noSrc = st.sources.length === 0;
          var wrap0 = el('<div class="page"></div>');
          var box = el(noSrc
            ? emptyStateHtml("bookOpen", "还没有书源", "先去「我的」导入你自己的书源，再去发现页找书收藏。", "去导入书源", "")
            : emptyStateHtml("bookOpen", "还没有收藏", "在书籍详情页点「加入书架」，书就会出现在这里。", "去发现页", "compass"));
          box.querySelector('[data-act="go"]').addEventListener("click", function () { goTab(noSrc ? "mine" : "discover"); });
          wrap0.appendChild(box);
          return wrap0;
        }
        var wrap = el('<div class="page"></div>');
        var head = el('<div class="page-head-row"><h1 class="page-title">收藏<span data-fav-count style="margin-left:8px;vertical-align:middle;font-size:15px;font-weight:500;color:var(--dim)">' + books.length + ' 本</span></h1></div>');
        wrap.appendChild(head);
        var card = el('<div class="fav-card"></div>');
        books.forEach(function (book) {
          var progress = st.progress[bookKey(book.sourceId, book.bookUrl)];
          var rowWrap = el('<div class="fav-row-wrap"></div>');
          var row = el(
            '<button type="button" class="book-row" style="padding-left:16px;padding-right:16px">' +
              coverHtml(book.coverUrl, book.name, COVER_ROW, "", true) +
              '<span class="meta"><span class="bname">' + esc(book.name) + "</span>" +
              '<span class="bauthor">' + esc(book.author) + "</span>" +
              '<span data-dyn="fav-progress" data-book-key="' + esc(book.key) + '" style="display:block;margin-top:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;color:var(--dim)">' +
              esc(progress ? ("读到 " + (progress.chapterName || ("第 " + (progress.chapterIndex + 1) + " 章")) + " · " + agoText(progress.updatedAt)) : (book.lastChapter || "尚未开始阅读")) +
              "</span></span></button>"
          );
          row.addEventListener("click", function () { openShelfBookToReader(book); });
          rowWrap.classList.add("lp-target");
          attachLongPress(rowWrap, function () {
            openBookSheet(book, function () { show(); });
          });
          rowWrap.appendChild(row);
          card.appendChild(rowWrap);
        });
        wrap.appendChild(card);
        return wrap;
      }
    
      "use strict";
      /* ================= 发现 ================= */
      var discoverUi = discoverUi || {
        sourceId: typeof uiSession.discoverSourceId === "string" ? uiSession.discoverSourceId : "",
        entries: [], loading: false, error: "", progress: "",
        elapsed: 0,
        infoMap: (uiSession.discoverInfoMap && typeof uiSession.discoverInfoMap === "object") ? Object.assign({}, uiSession.discoverInfoMap) : {},
        busyAction: "", loadedKey: "", loadSeq: 0,
        /* 当前屏上这套发现内容在 discoverCache 里的键（书源+当时选择
           指纹）。进书/阅读后书源变量会被详情/目录/正文任务改动，
           指纹随之漂移；只按新指纹拼键查缓存就会误判「没缓存」、
           返回发现页自动重跑 explore（2026-12-12 12:25 真机）。
           把当时那套的键记下来，返回时按这个键（或该书源最近一套）
           命中缓存画原列表，绝不因指纹漂移自动刷新。 */
        cacheKey: typeof uiSession.discoverCacheKey === "string" ? uiSession.discoverCacheKey : "",
        scrollTop: typeof uiSession.discoverScrollTop === "number" ? uiSession.discoverScrollTop : 0,
        /* 无缓存时自动加载只试一次（按书源记，存 session 防重载
           后又自动 explore 成环）；加载成功/命中缓存后清除，
           缓存被手动清掉时下次回来仍能自动加载一次。失败后靠
           页面上的重试/右上角刷新手动再试。 */
        autoAttempted: (uiSession.discoverAutoAttempted && typeof uiSession.discoverAutoAttempted === "object")
          ? Object.assign({}, uiSession.discoverAutoAttempted) : {},
        lastCacheBeacon: "",
        /* 已有加载在跑时又来了新的加载请求：只记一笔，等当前这轮跑完
           最多再补跑一轮（用最新选择），不让请求在引擎队列里叠成一串
           连续刷新。 */
        reloadWanted: false, reloadFresh: false,
        /* 当前展开的分类分组在 segments 里的下标，-1 = 全部分组收起。
           发现页打开时只画平台和分组标题，点哪个分组才画哪个分组的
           分类，不一次性把所有分类全铺开。 */
        openGroup: -1,
      };
      /* 把引擎 / 网络抛出的原始错误归类成用户能看懂的具体原因，原文附在后面。 */
      /* 发现页当前选的书源和分类/平台选择同步存档：重载后恢复到
         原来的书源和选择，不重置回第一个书源/默认分类。 */
      function saveDiscoverUi() {
        saveUiSession({ discoverSourceId: discoverUi.sourceId, discoverInfoMap: discoverUi.infoMap,
          discoverCacheKey: discoverUi.cacheKey || "",
          discoverScrollTop: discoverUi.scrollTop || 0,
          discoverAutoAttempted: discoverUi.autoAttempted || {} });
        /* 同步镜像到 localStorage（v1.28）：退出 App 后 session
           没了，下次冷启动进发现页仍恢复到最后选的目录
           （书源/偏好/模式/源站/标签）与滚动位置。选择每次
           变化都经这里存，selTag 一并带上。 */
        try {
          storageSet("novelreader.discoverSel.v1", JSON.stringify({
            sourceId: discoverUi.sourceId || "",
            infoMap: discoverUi.infoMap || {},
            cacheKey: discoverUi.cacheKey || "",
            scrollTop: discoverUi.scrollTop || 0,
            selTag: discoverUi.selTag || null,
            at: Date.now(),
          }));
        } catch (e) { /* 存不下不影响本次使用 */ }
      }
      /* 滚动位置实时存（节流）：停在发现页直接退出 App 时，
         show() 的离开保存不会触发，靠这里把最后位置落盘；
         切后台/关页面再补存一次。 */
      (function () {
        var scrollSaveTimer = 0;
        function captureDiscScroll() {
          if (!discoverHost || !document.body.contains(discoverHost)) return false;
          var scroller = discoverHost.closest ? discoverHost.closest("main") : null;
          if (!scroller) return false;
          discoverUi.scrollTop = scroller.scrollTop;
          return true;
        }
        document.addEventListener("scroll", function (e) {
          if (!discoverHost || !e.target || !e.target.contains ||
              !e.target.contains(discoverHost)) return;
          if (!captureDiscScroll()) return;
          if (scrollSaveTimer) return;
          scrollSaveTimer = window.setTimeout(function () {
            scrollSaveTimer = 0;
            saveDiscoverUi();
          }, 400);
        }, { capture: true, passive: true });
        document.addEventListener("visibilitychange", function () {
          if (document.visibilityState === "hidden" && captureDiscScroll()) saveDiscoverUi();
        });
        window.addEventListener("pagehide", function () {
          if (captureDiscScroll()) saveDiscoverUi();
        });
      })();
      function discoverCacheBeacon(kind, key) {
        var tag = kind + "|" + (key || "");
        if (discoverUi.lastCacheBeacon === tag) return;
        discoverUi.lastCacheBeacon = tag;
        if (window.__diagBeacon) {
          window.__diagBeacon(kind === "hit" ? "discover-cache-hit" : "discover-cache-miss");
        }
      }
      function discoverErrorText(e) {
        var msg = e instanceof Error ? e.message : String(e);
        if (/超时/.test(msg)) return "加载超时：" + msg;
        if (/无法解析|解析失败|无法处理/.test(msg)) return "数据解析失败：" + msg;
        if (/无法连接|Failed to fetch|NetworkError|网络/.test(msg)) return "网络请求失败：" + msg;
        return msg;
      }
      function explorableSources() {
        return app.state.sources.filter(function (s) { return s.enabled && s.source.enabledExplore !== false && s.source.exploreUrl; });
      }
      /* 平台（来源）选项不再砍掉：发现页上每行只平铺前几个选项，剩下的
         收进行尾的「更多」，点开底部弹层就能选到全部平台。这样页面打开
         轻、渲染快，又不会像以前那样第 7 个起的平台根本选不到。 */
      function trimDiscoverPlatforms(entries) {
        return entries || [];
      }
      /* 发现页内容缓存：每个书源在每套选择（平台/模式/偏好）下成功加载
         的发现条目（平台/分类控件 + 分类链接）分别存进 localStorage。
         发现页一打开就用缓存把页面画全——书源、平台都立刻可选——而且
         缓存画完就是定稿：不再后台自动刷新、不再整页重画。页面被系统
         重载（重置）时同理：标签恢复（见启动处）+ 缓存秒画，画面和
         重载前一致，不闪、不重刷。想更新内容，用户自己点右上角的刷新
         按钮。只有当前这套选择完全没有缓存时才真正加载一次。 */
      /* v3：缓存键从「书源」细化到「书源 + 当前选择」。平台/模式/偏好
         这些选择都存在书源变量（config）里，变量指纹一变就是另一套
         选择。按选择分开存之后：选到七猫只为七猫存一份它自己的分类，
         切回之前选过的平台直接用缓存画出来、一个请求都不发；只有从没
         加载过的选择才真正跑一次发现（书源脚本内部也只按当前选中的
         平台调它自己的分类接口）。v2 的旧缓存键对不上，自然作废。 */
      var DISCOVER_CACHE_KEY = "novelreader.discoverCache.v4";
      /* 发现缓存总量封顶 200KB（2026-12-12 真机普查
         discoverCache.v3:475994，打开新书时与目录种子
         366KB+书源 147KB 叠加抬高基线）。封顶规则（12:25
         真机返回发现页自动刷新后定死）：当前选择那套永远
         保留，只清其它历史选择（按最近使用 LRU 清）；当前
         一套本身超限时从尾部截断标签/列表条数（控件与前
         面的标签保留），绝不整套删除——删了返回发现页就
         缓存未命中、自动重跑 explore，还 spawn Worker。 */
      var DISCOVER_CACHE_CAP = 200000;
      function discoverCacheKey(sourceId) {
        return sourceId + "|" + stateFingerprint(sourceStateOf(sourceId));
      }
      function slimDiscoverEntries(entries) {
        if (!Array.isArray(entries)) return [];
        return entries.map(function (e) {
          if (!e || typeof e !== "object") return e;
          var o = {};
          ["type", "title", "url", "action", "chars", "default"].forEach(function (k) {
            if (e[k] !== undefined) o[k] = e[k];
          });
          if (e.style && typeof e.style === "object" &&
              e.style.layout_flexBasisPercent !== undefined) {
            o.style = { layout_flexBasisPercent: e.style.layout_flexBasisPercent };
          }
          return o;
        });
      }
      function readDiscoverCache() {
        try {
          var raw = storageGet(DISCOVER_CACHE_KEY);
          var obj = raw ? JSON.parse(raw) : null;
          return obj && typeof obj === "object" ? obj : {};
        } catch (e) { return {}; }
      }
      function discoverCacheEntryValid(v) {
        return !!(v && Array.isArray(v.entries) && v.entries.length);
      }
      function discoverKeysByRecent(all) {
        return Object.keys(all || {}).filter(function (k) {
          return discoverCacheEntryValid(all[k]);
        }).sort(function (a, b) {
          return ((all[b].at || 0) - (all[a].at || 0)) || (a < b ? -1 : 1);
        });
      }
      /* 当前选择在缓存里的键：优先屏上这套记下的 cacheKey
         （指纹漂移也不怕），其次当前指纹的精确键，再次该
         书源最近一套（旧版本没记 cacheKey 时靠它兜底，
         真机上那套 255KB 缓存就是这样找回来的）。 */
      function currentDiscoverCacheKeyIn(all, preferredKey) {
        if (preferredKey && discoverCacheEntryValid(all[preferredKey])) return preferredKey;
        var sourceId = (typeof discoverUi !== "undefined" && discoverUi.sourceId) || "";
        if (typeof discoverUi !== "undefined" && discoverUi.cacheKey &&
            discoverCacheEntryValid(all[discoverUi.cacheKey]) &&
            (!sourceId || discoverUi.cacheKey.indexOf(sourceId + "|") === 0)) {
          return discoverUi.cacheKey;
        }
        if (sourceId) {
          var exact = discoverCacheKey(sourceId);
          if (discoverCacheEntryValid(all[exact])) return exact;
          var prefix = sourceId + "|";
          var recent = discoverKeysByRecent(all).filter(function (k) {
            return k.indexOf(prefix) === 0;
          });
          if (recent.length) return recent[0];
        }
        if (typeof uiSession !== "undefined" && uiSession.discoverCacheKey &&
            discoverCacheEntryValid(all[uiSession.discoverCacheKey])) {
          return uiSession.discoverCacheKey;
        }
        var keys = discoverKeysByRecent(all);
        return keys.length ? keys[0] : "";
      }
      function isDiscoverControlEntry(e) {
        return !!(e && (e.type === "text" || e.type === "button" ||
          e.type === "select" || e.type === "toggle"));
      }
      /* 把 keep 瘦到封顶内：先按 LRU 删非当前套；只剩当前
         套仍超限时截断它自己的列表——先从尾部砍标签/链接
         条目（保留控件和前面可见的标签），还超限再砍控件
         选项（保留当前选中值），最后才动 infoMap 长值。
         当前套本身永不整套删除。 */
      function fitDiscoverCacheToCap(keep, currentKey) {
        var payload = JSON.stringify(keep);
        for (var guard = 0; guard < 60 && payload.length > DISCOVER_CACHE_CAP; guard++) {
          var others = Object.keys(keep).filter(function (k) { return k !== currentKey; })
            .sort(function (a, b) { return (keep[a].at || 0) - (keep[b].at || 0); });
          if (others.length) {
            delete keep[others[0]];
            payload = JSON.stringify(keep);
            continue;
          }
          var entry = keep[currentKey];
          if (!entry || !Array.isArray(entry.entries)) break;
          var linkIdx = [];
          entry.entries.forEach(function (e, idx) {
            if (!isDiscoverControlEntry(e)) linkIdx.push(idx);
          });
          /* 前 12 条链接（分组标题+首屏标签）留住，只砍后面的。 */
          var removable = linkIdx.slice(12);
          if (removable.length) {
            var excess = payload.length - DISCOVER_CACHE_CAP;
            var removeCount = Math.max(1, Math.min(removable.length,
              Math.ceil(linkIdx.length * excess / payload.length * 1.05)));
            var drop = {};
            removable.slice(removable.length - removeCount).forEach(function (idx) { drop[idx] = 1; });
            entry.entries = entry.entries.filter(function (_e, idx) { return !drop[idx]; });
            entry.truncated = (entry.truncated || 0) + removeCount;
            payload = JSON.stringify(keep);
            continue;
          }
          var cutChars = false;
          entry.entries.forEach(function (e) {
            if (!isDiscoverControlEntry(e) || !Array.isArray(e.chars) || e.chars.length <= 8) return;
            var selected = entry.infoMap && entry.infoMap[e.title] != null
              ? String(entry.infoMap[e.title])
              : (e.default != null ? String(e.default) : "");
            var next = e.chars.slice(0, Math.max(8, Math.floor(e.chars.length / 2)));
            if (selected && next.map(String).indexOf(selected) < 0) next.push(selected);
            e.chars = next;
            cutChars = true;
          });
          if (cutChars) {
            entry.truncated = (entry.truncated || 0) + 1;
            payload = JSON.stringify(keep);
            continue;
          }
          var cutInfo = false;
          if (entry.infoMap && typeof entry.infoMap === "object") {
            Object.keys(entry.infoMap).forEach(function (k) {
              var v = entry.infoMap[k];
              if (typeof v === "string" && v.length > 200) {
                entry.infoMap[k] = v.slice(0, 200);
                cutInfo = true;
              }
            });
          }
          if (cutInfo) { payload = JSON.stringify(keep); continue; }
          break;
        }
        return payload;
      }
      /* 封顶统一入口：当前套排第一、其余按最近补满 keepSets
         套，再 fit 到总量封顶。返回 {keep, payload, currentKey}，
         currentKey 在 keep 里必存在（all 非空时）。 */
      function capDiscoverCache(all, keepSets, preferredKey) {
        var currentKey = currentDiscoverCacheKeyIn(all, preferredKey);
        var ordered = discoverKeysByRecent(all);
        if (currentKey) {
          ordered = [currentKey].concat(ordered.filter(function (k) { return k !== currentKey; }));
        }
        var keep = {};
        ordered.slice(0, Math.max(1, keepSets || 3)).forEach(function (k) {
          var v = all[k] || {};
          keep[k] = { entries: slimDiscoverEntries(v.entries),
            infoMap: (v.infoMap && typeof v.infoMap === "object") ? Object.assign({}, v.infoMap) : {},
            at: v.at || 0 };
          if (typeof v.scrollTop === "number") keep[k].scrollTop = v.scrollTop;
          if (v.truncated) keep[k].truncated = v.truncated;
        });
        if (currentKey && !keep[currentKey]) currentKey = "";
        var payload = fitDiscoverCacheToCap(keep, currentKey);
        return { keep: keep, payload: payload, currentKey: currentKey };
      }
      /* 把已存发现缓存瘦到封顶内：raw 不超限零解析直接
         返回（进详情/阅读器时调用不添峰值）；超限才解析
         一次。当前套必保留（信标 discover-trim-keep-current
         对齐日志），其余历史选择按 LRU 清。返回瘦身后字节数。 */
      function trimDiscoverCacheStored(keepSets, force) {
        try {
          var raw = storageGet(DISCOVER_CACHE_KEY);
          if (!raw || (raw.length <= DISCOVER_CACHE_CAP && !force)) return raw ? raw.length : 0;
          var all = JSON.parse(raw);
          if (!all || typeof all !== "object") return raw.length;
          var capped = capDiscoverCache(all, keepSets);
          storageSet(DISCOVER_CACHE_KEY, capped.payload);
          if (capped.currentKey && typeof discoverUi !== "undefined" &&
              (!discoverUi.sourceId ||
               capped.currentKey.indexOf(discoverUi.sourceId + "|") === 0)) {
            discoverUi.cacheKey = capped.currentKey;
            saveDiscoverUi();
          }
          if (window.__diagBeacon) {
            window.__diagBeacon("discover-trim-" + raw.length + "-" + capped.payload.length +
              (capped.payload.length > DISCOVER_CACHE_CAP ? "-over" : ""));
            if (capped.currentKey) window.__diagBeacon("discover-trim-keep-current");
          }
          return capped.payload.length;
        } catch (e) { return 0; }
      }
      function writeDiscoverCache(sourceId, entries, infoMap) {
        try {
          var key = discoverCacheKey(sourceId);
          var all = readDiscoverCache();
          all[key] = { entries: slimDiscoverEntries(entries),
            infoMap: Object.assign({}, infoMap || {}), at: Date.now(),
            scrollTop: discoverUi.scrollTop || 0 };
          /* 只留当前套+最近两套历史选择且总量≤200KB：当前套
             超限截断列表也不整套丢（见 fitDiscoverCacheToCap）。 */
          var capped = capDiscoverCache(all, 3, key);
          storageSet(DISCOVER_CACHE_KEY, capped.payload);
          discoverUi.cacheKey = key;
          saveDiscoverUi();
          if (window.__diagBeacon) {
            window.__diagBeacon("discover-trim-keep-current");
            if (capped.payload.length > DISCOVER_CACHE_CAP) {
              window.__diagBeacon("discover-trim-over-" + capped.payload.length);
            }
          }
          return key;
        } catch (e) { return ""; /* 缓存写失败不影响本次使用 */ }
      }
      /* 查发现缓存。allowFallback=false 只认当前指纹的精确键
         （用户刚切平台/分类触发的加载用：新选择没缓存就该
         真加载，不能拿旧选择冒充）；allowFallback=true 是
         返回发现页/重载恢复用：记下的 cacheKey、精确键、
         该书源最近一套任一命中都画缓存，绝不自动 explore。 */
      function pickDiscoverCache(sourceId, allowFallback) {
        var all = readDiscoverCache();
        var exact = discoverCacheKey(sourceId);
        var candidates = [];
        if (allowFallback && discoverUi.cacheKey &&
            discoverUi.cacheKey.indexOf(sourceId + "|") === 0) {
          candidates.push(discoverUi.cacheKey);
        }
        candidates.push(exact);
        if (allowFallback) {
          var prefix = sourceId + "|";
          discoverKeysByRecent(all).forEach(function (k) {
            if (k.indexOf(prefix) === 0 && candidates.indexOf(k) < 0) candidates.push(k);
          });
        }
        for (var i = 0; i < candidates.length; i++) {
          if (discoverCacheEntryValid(all[candidates[i]])) {
            return { key: candidates[i], value: all[candidates[i]] };
          }
        }
        return null;
      }
      function cachedDiscoverFor(sourceId, allowFallback) {
        var picked = pickDiscoverCache(sourceId, allowFallback);
        return picked ? picked.value : null;
      }
      function hydrateDiscoverFromCache() {
        if (discoverUi.entries.length > 0) return true;
        var list = explorableSources();
        if (!list.length) return false;
        var active = list.filter(function (s) { return s.id === discoverUi.sourceId; })[0] || list[0];
        /* 必须把 sourceId 一并定下来：show() 拿 discoverUi.sourceId 拼
           校验键，hydrate 只写 loadedKey 不写 sourceId 时两者对不上，
           有缓存也会被误判成没加载、再整轮跑一次发现。 */
        discoverUi.sourceId = active.id;
        var picked = pickDiscoverCache(active.id, true);
        if (!picked) {
          discoverCacheBeacon("miss", active.id);
          if (uiSession.discoverSourceId !== active.id) saveDiscoverUi();
          return false;
        }
        var cached = picked.value;
        discoverUi.entries = trimDiscoverPlatforms(cached.entries);
        var sessionInfo = (uiSession.discoverSourceId === active.id &&
          uiSession.discoverInfoMap && typeof uiSession.discoverInfoMap === "object")
          ? uiSession.discoverInfoMap : {};
        discoverUi.infoMap = Object.assign({},
          (cached.infoMap && typeof cached.infoMap === "object") ? cached.infoMap : {},
          sessionInfo, discoverUi.infoMap);
        discoverUi.cacheKey = picked.key;
        if (!discoverUi.scrollTop && typeof cached.scrollTop === "number") {
          discoverUi.scrollTop = cached.scrollTop;
        }
        /* 缓存即当前内容：把 loadedKey 标成已加载，show() 就不会再
           触发一次后台加载把整页重画。系统重载后回到发现页，看到的
           就是重载前那一页，静静停住，不刷新。 */
        discoverUi.loadedKey = active.id + "|" + app.exploreNonce;
        if (discoverUi.autoAttempted[active.id]) delete discoverUi.autoAttempted[active.id];
        saveDiscoverUi();
        discoverCacheBeacon("hit", picked.key);
        return true;
      }
      /* 加载请求的统一入口（给书源脚本的 refreshExplore 副作用用）：
         已经有一轮在跑时不再新起一轮，只记下「跑完再补一轮」，补跑时
         读的是最新选择。连点几下平台/分类，最多多跑一轮，不会一串
         发现请求排着队把页面刷个不停。 */
      function requestDiscoverLoad(fresh) {
        if (discoverUi.loading) {
          discoverUi.reloadWanted = true;
          if (fresh) discoverUi.reloadFresh = true;
          return;
        }
        void loadDiscover(fresh);
      }
      async function loadDiscover(fresh) {
        var list = explorableSources();
        var active = list.filter(function (s) { return s.id === discoverUi.sourceId; })[0] || list[0];
        if (!active) return;
        discoverUi.sourceId = active.id;
        if (uiSession.discoverSourceId !== active.id) saveDiscoverUi();
        /* 每次加载递增序号：旧加载晚返回时直接丢弃结果，不能覆盖新加载的
           状态，更不能动当前标签。整个过程只重绘发现页，绝不调用 show()
           切页——超时、请求失败、解析异常都只落在 error 里，停留在发现页
           显示原因 + 重试按钮。 */
        var seq = ++discoverUi.loadSeq;
        /* 缓存优先：当前这套选择（平台/模式/偏好）以前成功加载过就直接
           用缓存画出来，一个网络请求都不发。只有从没加载过的选择、或
           用户点右上角刷新（fresh）才真正跑书源脚本。这样选到七猫时
           只调七猫的分类接口，切回看过的平台更是零调用；分类名下面
           的书单本来就只在点开某个分类时才加载，这里更不会预调。 */
        if (!fresh) {
          /* 这里只认精确键：走到 loadDiscover 的非 fresh 调用
             要么是用户刚切了平台/分类（refreshExplore），要么
             是完全无缓存时 show() 的一次自动加载。返回发现页
             的缓存命中走 hydrate 的回退查找，不经过这里拿旧
             选择冒充新选择。 */
          var picked = pickDiscoverCache(active.id, false);
          if (picked) {
            discoverUi.entries = trimDiscoverPlatforms(picked.value.entries);
            if (picked.value.infoMap && typeof picked.value.infoMap === "object") {
              discoverUi.infoMap = Object.assign({}, picked.value.infoMap, discoverUi.infoMap);
            }
            discoverUi.cacheKey = picked.key;
            discoverUi.openGroup = -1;
            discoverUi.error = "";
            discoverUi.loadedKey = active.id + "|" + app.exploreNonce;
            if (discoverUi.autoAttempted[active.id]) delete discoverUi.autoAttempted[active.id];
            saveDiscoverUi();
            discoverCacheBeacon("hit", picked.key);
            discFadeNext = true;
            paintDiscover();
            return;
          }
          /* 真要跑 explore 前先记一笔自动尝试：这轮若失败或
             途中被系统重载，返回/恢复时不再自动重跑成环，
             等用户点重试或右上角刷新。成功后清除（见下）。 */
          discoverUi.autoAttempted[active.id] = Date.now();
          saveDiscoverUi();
        }
        /* 同一书源手动刷新（fresh 且屏上就是这个源的内容）：不做变淡→
           变亮的明暗过渡，旧内容全亮留着、新内容直接替换——刷新时整页
           先暗后亮就是 Zheng 说的闪一下。切换书源/平台（非 fresh 或
           屏上是别的源）才走变淡淡入。 */
        var sameSourceRefresh = !!fresh && discoverUi.entries.length > 0 &&
          discoverUi.loadedKey.indexOf(active.id + "|") === 0;
        discNoDim = sameSourceRefresh;
        discoverUi.loading = true;
        discoverUi.error = "";
        /* 已有内容时不整块重绘来表达加载中：原地变淡+禁用+
           正在加载行（markDiscBusy）就够，旧内容留到新内容
           上屏才被局部替换。以前这里 paintDiscover 整块换
           DOM、收尾再换一次，一次选平台换两三次整页——叠上
           action/explore 的 Worker 峰值就是闪屏/重载。无内容
           时才重绘出骨架屏。 */
        if (discoverUi.entries.length) markDiscBusy(sameSourceRefresh);
        else paintDiscover();
        /* 先让这一帧「加载中」的画面真正画上屏，再开始跑书源引擎：引擎
           执行会长时间占住主线程，不让出这一帧，点按后的变淡/转圈反馈
           根本来不及显示，用户只看到画面冻住、半天后猛地跳变。 */
        await nextFrame();
        try {
          /* 发现页加载也设 120 秒截止：接口挂住时快速认输显示
             失败，不占住引擎串行队列把后面目录/正文的加载一起
             拖死。正常加载远用不到这么久。 */
          var outcome = await run(active.id, "explore", undefined, {
            fresh: fresh, timeoutMs: 120000,
          });
          if (seq !== discoverUi.loadSeq) return;
          /* 常驻只留瘦身条目（页面真用到的字段）：explore 原始
             结果整份留在内存+只读缓存里是 explore 后重载的
             叠峰来源，落盘缓存才是它的归宿（封顶截断见
             writeDiscoverCache），Worker 已在 runEngine 里
             explore-done 时终止归还 WASM 堆。 */
          discoverUi.entries = slimDiscoverEntries(trimDiscoverPlatforms(outcome.value.entries || []));
          outcome.value.entries = [];
          /* 新一批分类（比如刚切换了平台）一律从全部分组收起开始，
             让用户自己点开要看的那个分组。 */
          discoverUi.openGroup = -1;
          /* 新内容到位：收尾重绘时淡入衔接，不硬切；同源刷新不淡入。 */
          discFadeNext = !sameSourceRefresh;
          discoverUi.loadedKey = active.id + "|" + app.exploreNonce;
          if (discoverUi.entries.length) {
            writeDiscoverCache(active.id, discoverUi.entries, discoverUi.infoMap);
            if (discoverUi.autoAttempted[active.id]) delete discoverUi.autoAttempted[active.id];
            saveDiscoverUi();
          } else {
            /* 接口成功但没返回分类（2026-12-17 书旗空间版白屏排查）：
               明确报出来留重试入口，不静默回到无内容状态让用户
               反复点、以为页面坏了。 */
            discoverUi.error = "这个书源没有返回发现分类，请点重试或换个书源。";
            discoverUi.autoAttempted[active.id] = Date.now();
            saveDiscoverUi();
          }
        } catch (e) {
          if (seq !== discoverUi.loadSeq) return;
          discoverUi.error = discoverErrorText(e);
          /* 失败后返回发现页不自动重试（手动刷新失败也一样）：
             错误和重试按钮留在页面上，等用户自己点。 */
          discoverUi.autoAttempted[active.id] = Date.now();
          saveDiscoverUi();
        } finally {
          if (seq === discoverUi.loadSeq) {
            discoverUi.loading = false;
            /* 收尾重绘统一走淡入衔接（成功/失败都一样）：旧内容变淡
               过就平滑变亮，没变淡过 paintDiscover 会自动跳过动画，
               不会出现亮度硬跳。 */
            discFadeNext = !sameSourceRefresh;
            try {
              paintDiscover();
            } catch (paintErr) {
              /* 渲染异常绝不能整页白屏（2026-12-17 书旗发现页）：
                 退回错误+重试状态再画一次；第二次还失败就保留
                 旧画面不动，至少搜索栏/书源行还在、能切源。 */
              discBeacon("discover-paint-error");
              discoverUi.error = "发现页显示出错，请点重试或换个书源。";
              discoverUi.entries = [];
              try { paintDiscover(); } catch (e2) { /* 保留旧画面 */ }
            }
            /* 加载期间又攒下新的加载请求（多半是用户连着切了选择）：
               只补跑一轮，读最新选择；补跑多半能命中刚存的分选择
               缓存，瞬间完成，不再连环刷新。 */
            discNoDim = false;
            if (discoverUi.reloadWanted) {
              var wantFresh = discoverUi.reloadFresh;
              discoverUi.reloadWanted = false;
              discoverUi.reloadFresh = false;
              void loadDiscover(wantFresh);
            }
          }
        }
      }
      var discoverHost = discoverHost || null;
      /* 下一次 paintDiscover 给新内容加淡入动画的标记：只在内容真正换了一
         批时置位（切换平台/书源后新数据到位），普通的忙碌态重绘不置位，
         避免页面没事就闪动。 */
      var discFadeNext = false;
      /* 同一书源手动刷新期间为 true：renderDiscover 不给内容加变淡类、
         paintDiscover 不做变亮衔接，刷新全程亮度不变。 */
      var discNoDim = false;
      /* 发现页顶部不再显示「正在更新发现页 / 正在加载发现页 · 已 X 秒」
         这类进度横幅（用户明确要求去掉）：加载状态只靠无内容时的骨架屏
         和刷新按钮自身的转动来表达，页面上方保持干净、安静。这个函数
         保留为空实现，loadDiscover 里的进度回调照常调用、互不影响。 */
      function paintDiscoverProgress() { /* 顶部进度横幅已按用户要求移除 */ }
      /* 等浏览器把当前这一帧真正画出来再继续：连等两帧动画帧回调后，
         此前改过的 DOM / 样式保证已经上屏。切换分类时先用它让出主线程，
         让点按反馈（高亮、变淡、转圈）先画出来，再去跑会长时间占住主
         线程的书源引擎——不让出这一帧，反馈来不及上屏，画面先冻住、
         后跳变，就是用户说的「点一下卡顿半天、突然闪一下」。 */
      function nextFrame() {
        return new Promise(function (resolve) {
          requestAnimationFrame(function () { requestAnimationFrame(resolve); });
        });
      }
      /* 在现有 DOM 上原地把分类/标签内容区轻轻变淡（CSS 平滑过渡），
         不重画整页：切换一开始就调它给即时反馈，新内容到位后由
         paintDiscover 从同样的亮度淡入衔接，全程没有硬替换的闪跳。 */
      function dimDiscContent() {
        if (!discoverHost) return;
        discoverHost.querySelectorAll(".disc-dim-row, .disc-links, .disc-books-inner").forEach(function (n) { n.classList.add("disc-switching"); });
      }
      /* 原地标忙碌：内容变淡 + 选项禁用 + 刷新图标转动，只动现有 DOM，
         不整页重建——整页重建本身又慢又闪，是卡顿感的另一半来源。 */
      function markDiscBusy(noDim) {
        if (!noDim) dimDiscContent();
        if (!discoverHost) return;
        discoverHost.querySelectorAll("[data-ctrl], [data-ctrl-btn], [data-more], [data-more-src], [data-more-tags]").forEach(function (b) { b.disabled = true; });
        /* 选项下方空白处亮出「正在加载」：加载期间用户有明确的等待落点，
           不用盯着变淡的旧内容猜还要等多久。 */
        var ld = discoverHost.querySelector(".disc-loading");
        /* 同源手动刷新不亮「正在加载」行：它平时 display:none 不占位，
           亮出来把书单往下推、刷新完收起又跳回去，就是刷新完莫名
           闪一下。刷新反馈只靠刷新图标转动。 */
        if (ld && !noDim) ld.classList.add("show");
        var rb = discoverHost.querySelector('[data-act="refresh"]');
        if (rb) {
          rb.disabled = true;
          var svg = rb.querySelector("svg");
          if (svg) svg.classList.add("animate-spin");
        }
      }
      function discBeacon(name) {
        if (window.__diagBeacon) window.__diagBeacon(name);
      }
      /* 原地清忙碌：action 结束且没触发发现加载时，只把变淡/
         禁用/转圈/正在加载行在现有 DOM 上撤掉，不整块重绘——
         为清一个忙碌态推倒整页正是点一下闪一下。 */
      function clearDiscBusy() {
        if (!discoverHost) return;
        discoverHost.querySelectorAll(".disc-switching").forEach(function (n) {
          n.classList.remove("disc-switching");
          n.style.removeProperty("opacity");
        });
        discoverHost.querySelectorAll("[data-ctrl], [data-ctrl-btn], [data-more], [data-more-src], [data-more-tags]").forEach(function (b) { b.disabled = false; });
        var ld = discoverHost.querySelector(".disc-loading");
        if (ld) ld.classList.remove("show");
        var rb = discoverHost.querySelector('[data-act="refresh"]');
        if (rb) {
          rb.disabled = false;
          var svg = rb.querySelector("svg");
          if (svg) svg.classList.remove("animate-spin");
        }
      }
      function paintDiscover() {
        /* 必须先把屏上的旧节点存下来、再 renderDiscover：renderDiscover
           内部会把 discoverHost 改指向它新建的节点（还没插入文档），若
           渲染完再拿 discoverHost 去 replaceWith，操作的就是新节点
           自己——它不在文档里，替换等于没换，旧内容一直留在屏上；而且
           此后 discoverHost 指向游离节点，后续每次 paintDiscover 都被
           下面的 contains 检查挡掉，markDiscBusy / dimDiscContent 也全
           落在看不见的节点上。结果发现页的原地更新整体失效，加载好的
           内容只能靠 show() 整页重建才出现，而 show() 先把 appRoot
           清空——那一帧全空白就是用户说的「加载完白屏一下」。先存旧
           节点、拿旧节点换新节点：同一次替换里旧内容直接被新内容顶
           掉，中间没有空白帧，原地淡入、变淡、转圈这套反馈也才真正
           落到屏上那个节点上。 */
        var oldHost = discoverHost;
        if (!oldHost || !document.body.contains(oldHost)) {
          /* 加载期间保活页被释放/页面重建时 discoverHost 会指向
             游离节点：以前这里直接什么都不画，加载完就是白屏
             （2026-12-17 书旗发现页）。先找回屏上现有的发现页
             节点原地更新；屏上也没有且当前就在发现页，就整页
             重建一次把内容画出来，不留白。 */
          var onScreen = document.querySelector(".disc-page");
          if (onScreen) {
            discoverHost = onScreen;
            oldHost = onScreen;
          } else if (typeof app !== "undefined" && app.route &&
              app.route.name === "tabs" && app.tab === "discover" &&
              typeof show === "function") {
            discBeacon("discover-paint-rebuild");
            show();
            return;
          } else {
            return;
          }
        }
        if (oldHost && document.body.contains(oldHost)) {
          /* 换 DOM 前记下滚动位置，换完恢复：整页高度变化时浏览器会把
             滚动钳到顶部，画面就像闪跳一下；保住滚动位置切换才稳。 */
          var scroller = oldHost.closest ? oldHost.closest("main") : null;
          var st = scroller ? scroller.scrollTop : 0;
          var fresh = renderDiscover();
          /* 新旧画面完全一致就不换 DOM：书源脚本的 refreshExplore、
             控件动作收尾、缓存命中等经常触发「内容没变」的重绘，
             整块替换+淡入重播就是发现页无故闪一下的来源。旧节点的
             事件监听照常有效，输入框焦点也不会被打断。 */
          if (fresh.innerHTML === oldHost.innerHTML) {
            discFadeNext = false;
            discoverHost = oldHost;
            /* 同源刷新内容没变：原地撤掉忙碌态（禁用/转圈），
               不然刷新按钮会一直转下去。 */
            if (discNoDim) clearDiscBusy();
            syncDiscoverTabCache(oldHost);
            return;
          }
          var dimmedNode = oldHost.querySelector(".disc-switching");
          var wasDimmed = !!dimmedNode;
          /* 旧内容变淡到什么亮度，新内容就从什么亮度接着变回全亮：
             以前淡入动画写死从 0.62 开始，变淡过渡还没走完（比如
             还在 0.9）新内容就先掉到 0.62 再亮回来，内容快出来时
             先暗一下——那就是闪。读当前计算亮度衔接，亮度全程单调。 */
          var startOpacity = dimmedNode ? window.getComputedStyle(dimmedNode).opacity : "";
          discFadeNext = false;
          /* 新内容带着「变淡」状态入场、而旧内容还没变淡时（比如点
             刷新按钮直接进加载），先以全亮插入、下一帧再加变淡类，
             让 opacity 过渡真正播出来；带着变淡类直接插入等于亮度
             瞬间掉一截，同样是闪。 */
          var dimTargets = [];
          if (!wasDimmed) {
            fresh.querySelectorAll(".disc-switching").forEach(function (n) {
              n.classList.remove("disc-switching");
              dimTargets.push(n);
            });
          }
          /* 局部替换，不再整块换 host + 旧画面覆盖层：发现页
             没有封面图、字体已就绪，同帧内把变了的分区换掉
             浏览器只画新画面一帧，不露底色；整块替换则新旧
             两份 DOM 同时存在叠 Worker 峰值、滚动还要恢复，
             是选源站/标签闪一下的来源。搜索栏（同书源时）、
             书源行、没变的尾部分区原节点保留，输入焦点与
             滚动位置天然不动。变了的选项行整行换（监听在
             新行上，闭包读 discoverHost/当前状态）。 */
          var keptSections = 0, replacedSections = 0;
          var sameSource = oldHost._discSourceId === fresh._discSourceId;
          var oldKids = Array.prototype.slice.call(oldHost.children);
          var freshKids = Array.prototype.slice.call(fresh.children);
          var kidCount = Math.max(oldKids.length, freshKids.length);
          for (var ki = 0; ki < kidCount; ki++) {
            var oNode = oldKids[ki], fNode = freshKids[ki];
            if (oNode && fNode && oNode.outerHTML === fNode.outerHTML &&
                (sameSource || !oNode.classList.contains("disc-search"))) {
              keptSections++;
              continue;
            }
            /* 书单分区列表没变（行数+首尾行文本一致）就保留
               旧节点，只同步变淡类和错误行：整区替换封面重
               解码就是切榜单整区闪（v1.61）。 */
            if (oNode && fNode &&
                oNode.classList.contains("disc-books") &&
                fNode.classList.contains("disc-books")) {
              var oRows = oNode.querySelectorAll(".book-row");
              var fRows = fNode.querySelectorAll(".book-row");
              var sameList = oRows.length > 0 && oRows.length === fRows.length &&
                oRows[0].textContent === fRows[0].textContent &&
                oRows[oRows.length - 1].textContent === fRows[fRows.length - 1].textContent;
              if (sameList) {
                var oInner = oNode.querySelector(".disc-books-inner");
                var fInner = fNode.querySelector(".disc-books-inner");
                if (oInner && fInner) {
                  oInner.classList.toggle("disc-switching",
                    fInner.classList.contains("disc-switching"));
                  var oErr = oInner.querySelector(".disc-books-err");
                  var fErr = fInner.querySelector(".disc-books-err");
                  if (fErr && !oErr) {
                    oInner.insertBefore(fErr, oInner.firstChild);
                    var rb2 = fErr.querySelector("[data-disc-books-retry]");
                    if (rb2) rb2.addEventListener("click", function () { void loadDiscBooks(true); });
                  } else if (!fErr && oErr) {
                    oErr.remove();
                  }
                }
                keptSections++;
                continue;
              }
            }
            if (oNode && fNode &&
                oNode.classList.contains("disc-controls") &&
                fNode.classList.contains("disc-controls")) {
              var oldRows = Array.prototype.slice.call(oNode.children);
              var freshRows = Array.prototype.slice.call(fNode.children);
              var rowCount = Math.max(oldRows.length, freshRows.length);
              for (var ri = 0; ri < rowCount; ri++) {
                var oRow = oldRows[ri], fRow = freshRows[ri];
                /* 书源行/文本输入行/无按钮行 HTML 没变就保留
                   原节点（监听只读当前状态）；分类/标签行即使
                   HTML 相同也换新行，避免旧条目的 action 闭包
                   残留。 */
                var keepRow = oRow && fRow && oRow.outerHTML === fRow.outerHTML &&
                  (oRow.querySelector("[data-src], [data-ctrl-text]") ||
                   !oRow.querySelector("button, input"));
                if (keepRow) { keptSections++; continue; }
                if (oRow && fRow) { oNode.replaceChild(fRow, oRow); replacedSections++; }
                else if (fRow) { oNode.appendChild(fRow); replacedSections++; }
                else if (oRow) { oNode.removeChild(oRow); replacedSections++; }
              }
              continue;
            }
            if (oNode && fNode) { oldHost.replaceChild(fNode, oNode); replacedSections++; }
            else if (fNode) { oldHost.appendChild(fNode); replacedSections++; }
            else if (oNode) { oldHost.removeChild(oNode); replacedSections++; }
          }
          oldHost._discSourceId = fresh._discSourceId;
          discoverHost = oldHost;
          discBeacon("discover-paint-partial-k" + keptSections + "-r" + replacedSections);
          if (!discNoDim && wasDimmed && startOpacity && startOpacity !== "1") {
            var brightTargets = oldHost.querySelectorAll(".disc-dim-row, .disc-links, .disc-books-inner");
            brightTargets.forEach(function (n) { n.style.opacity = startOpacity; });
            requestAnimationFrame(function () {
              requestAnimationFrame(function () {
                brightTargets.forEach(function (n) { n.style.opacity = "1"; });
                window.setTimeout(function () {
                  brightTargets.forEach(function (n) { n.style.removeProperty("opacity"); });
                }, 420);
              });
            });
          }
          if (discNoDim) {
            /* 同源刷新：确保没有任何残留变淡类/内联亮度卡在屏上。 */
            oldHost.querySelectorAll(".disc-switching").forEach(function (n) {
              n.classList.remove("disc-switching");
              n.style.removeProperty("opacity");
            });
          }
          if (dimTargets.length && !discNoDim) {
            /* 变淡目标以换完后屏上实际节点为准：没变的分区保留
               的是旧节点，fresh 里对应的游离节点加类没用。 */
            requestAnimationFrame(function () {
              oldHost.querySelectorAll(".disc-dim-row, .disc-links, .disc-books-inner").forEach(function (n) {
                n.classList.add("disc-switching");
              });
            });
          }
          if (scroller && st && scroller.scrollTop !== st) scroller.scrollTop = st;
          syncDiscoverTabCache(oldHost);
        }
      }
      /* 发现页原地更新后，把标签页保活缓存的签名同步到当前状态：
         不然切到别的标签再切回来，签名对不上会误判「数据变了」，
         把已经画好的发现页整页重建一遍，又闪一下。tabPageCache /
         tabSignature 定义在后面的路由脚本里，运行时才调用。 */
      function syncDiscoverTabCache(host) {
        try {
          if (typeof tabPageCache === "undefined" || typeof tabSignature !== "function") return;
          var entry = tabPageCache.discover;
          if (entry && entry.main && entry.main.contains(host)) {
            entry.sig = tabSignature("discover");
            entry.entries = discoverUi.entries;
          }
        } catch (e) { /* 保活签名同步失败最多下次重画，不影响当前页 */ }
      }
      /* ===== 标签下书单（参考 App 排列）：选定具体标签后，书籍
         直接显示在标签行下面，不再跳独立书单页。旧书单留到新
         书单上屏才局部替换（只换 .disc-books 区，选项行/搜索
         栏/滚动位置不动），加载失败显示原因 + 重试。书单缓存
         与独立书单页共用 novelreader.listCache，重载/返回时
         画缓存、不重跑引擎。懒加载不变：只有用户点标签才取书。 */
      if (!discoverUi.books) {
        discoverUi.books = { key: "", displayKey: "", displaySourceId: "",
          items: [], page: 1, done: false, shown: 20,
          loading: false, loadingMore: false, error: "", stale: false, seq: 0, obs: null };
      }
      if (discoverUi.selTag === undefined) {
        var savedTag = uiSession.discoverSelTag;
        discoverUi.selTag = (savedTag && savedTag.url && savedTag.sourceId)
          ? { title: String(savedTag.title || ""), url: String(savedTag.url),
              group: String(savedTag.group || ""), sourceId: String(savedTag.sourceId) }
          : null;
      }
      function discTagKey(tag) { return tag ? tag.sourceId + "|" + tag.url : ""; }
      function saveDiscBooksCache() {
        try {
          var b = discoverUi.books;
          if (!discoverUi.selTag || b.displayKey !== discTagKey(discoverUi.selTag)) return;
          var cacheItems = b.items.map(function (it) {
            return (it && typeof it.intro === "string" && it.intro.length > 100)
              ? Object.assign({}, it, { intro: it.intro.slice(0, 100) }) : it;
          });
          var id = "list|" + discoverUi.selTag.sourceId + "|" + discoverUi.selTag.url;
          var payload = JSON.stringify({ id: id, items: cacheItems, page: b.page, done: b.done });
          while (payload.length >= 380000 && cacheItems.length > 20) {
            cacheItems = cacheItems.slice(0, Math.max(20, Math.floor(cacheItems.length * 380000 / payload.length)));
            payload = JSON.stringify({ id: id, items: cacheItems, page: b.page, done: false });
          }
          if (payload.length < 400000) sessionSet("novelreader.listCache", payload);
          /* 冷启动恢复书单（v1.28）：同一份再存 localStorage，
             上限收紧到 250KB 内（截尾部条目），退出重开进发现页
             直接画缓存书单，不重拉。 */
          var localItems = cacheItems;
          var localPayload = payload;
          while (localPayload.length >= 250000 && localItems.length > 20) {
            localItems = localItems.slice(0, Math.max(20, Math.floor(localItems.length * 250000 / localPayload.length)));
            localPayload = JSON.stringify({ id: id, items: localItems, page: b.page, done: false });
          }
          if (localPayload.length < 260000) storageSet("novelreader.discBooks.v1", localPayload);
          /* 多标签榜单缓存（v1.59）：每个榜单标签各存一份，
             切回看过的标签先画缓存、后台更新，不再等几秒。
             上限约 600KB、留最近 12 个标签，LRU 淘汰。 */
          try {
            var multi = JSON.parse(storageGet("novelreader.discBooksMulti.v1") || "null") || {};
            multi[id] = { items: cacheItems.slice(0, 40), page: b.page, done: b.done, at: Date.now() };
            var keys = Object.keys(multi).sort(function (x, y) { return (multi[y].at || 0) - (multi[x].at || 0); });
            keys.slice(12).forEach(function (k) { delete multi[k]; });
            var mp = JSON.stringify(multi);
            while (mp.length > 600000 && keys.length > 1) {
              delete multi[keys.pop()];
              mp = JSON.stringify(multi);
            }
            if (mp.length <= 620000) storageSet("novelreader.discBooksMulti.v1", mp);
          } catch (e3) { /* 多标签缓存写失败不影响显示 */ }
        } catch (e) { /* 缓存写失败不影响本次显示 */ }
      }
      function restoreDiscBooksFromCache() {
        var tag = discoverUi.selTag, b = discoverUi.books;
        if (!tag || b.displayKey === discTagKey(tag)) return;
        try {
          var lc = JSON.parse(sessionGet("novelreader.listCache") || "null");
          if (!lc || lc.id !== "list|" + tag.sourceId + "|" + tag.url) {
            /* session 没了（退出重开）：用 localStorage 那份。 */
            try { lc = JSON.parse(storageGet("novelreader.discBooks.v1") || "null"); }
            catch (e2) { lc = null; }
          }
          var usable = lc && Array.isArray(lc.items) && lc.items.some(function (it) {
            return it && (it.bookUrl || (it.book_id != null && it.book_id !== ""));
          });
          if (lc && lc.id === "list|" + tag.sourceId + "|" + tag.url &&
              Array.isArray(lc.items) && lc.items.length && usable) {
            b.items = lc.items;
            b.page = typeof lc.page === "number" && lc.page > 0 ? lc.page : 1;
            b.done = !!lc.done;
            b.shown = 20;
            b.key = b.displayKey = discTagKey(tag);
            b.displaySourceId = tag.sourceId;
            b.error = "";
            discBeacon("discover-books-restore-cache-" + b.items.length);
          }
        } catch (e) { /* 缓存不可用就等用户点标签加载 */ }
      }
      function discBooksHtml(activeId, switching) {
        var b = discoverUi.books, tag = discoverUi.selTag;
        restoreDiscBooksFromCache();
        var showBooks = tag && tag.sourceId === activeId;
        /* 切榜单禁止整页加载中白屏（v1.60）：只要有旧列表，
           无论 switching 标记如何都保留旧列表到新列表回来。 */
        if (!showBooks && b.items.length) showBooks = true;
        if (!showBooks && !(b.stale && b.items.length && switching)) {
          /* 不在这里清旧列表（v1.61）：加载失败/切源后旧列表
             要留着，只剩错误条+分类条就是这里清掉的。清列表
             只走 clearDiscTag 的明确路径。 */
          return "";
        }
        var dim = (b.loading && b.stale && b.items.length) || (switching && b.stale);
        var h = '<div class="disc-books-inner' + (dim ? " disc-switching" : "") + '">';
        if (b.error && !b.loading) {
          /* 有旧列表时错误只是一行小提示+重试，不遮挡/不顶走
             列表（v1.61）；没列表时才用大错误块。 */
          h += b.items.length
            ? '<div class="disc-books-err disc-books-err-inline"><span class="err-text">加载失败，仍显示上次列表</span><button type="button" class="btn-fill" data-disc-books-retry="">重试</button></div>'
            : '<div class="disc-books-err"><p class="err-text" style="margin:0">加载失败：' + esc(b.error) +
              '</p><button type="button" class="btn-fill" data-disc-books-retry="" style="margin-top:9px;height:36px">重试</button></div>';
        }
        if (b.loading && !b.items.length) {
          h += '<p class="progress-line" style="justify-content:center;padding:16.2px 14.4px 1.8px"><span class="disc-spinner" aria-hidden="true"></span>正在加载「' +
            esc(tag ? tag.title : "") + '」的书籍…</p>' +
            [0, 1, 2].map(function () {
              return '<div class="skel-book"><div class="skel-cover animate-pulse"></div><div class="skel-lines"><div class="skel-line animate-pulse" style="width:52%"></div><div class="skel-line animate-pulse" style="width:38%"></div><div class="skel-line animate-pulse" style="width:44%"></div></div></div>';
            }).join("");
        } else if (b.items.length) {
          var stored = storedOf(b.displaySourceId || activeId);
          var sourceName = stored ? sourceDisplayName(stored) : undefined;
          /* 来源平台兜底（2026-12-13 参考截图 来源：书山·七猫）：
             条目自带 source/bookUrl 参数时 bookRowHtml 逐条解析；
             都没有时用发现页当前选的源站（来源行选中值，其次书源
             配置 discover_source）。旧书单变淡留着切换时不套当前
             选择，避免把上一源的书标错平台。 */
          var fallbackPlatform = "";
          if ((b.displaySourceId || activeId) === activeId && !b.stale) {
            var entries = Array.isArray(discoverUi.entries) ? discoverUi.entries : [];
            for (var ei = 0; ei < entries.length && !fallbackPlatform; ei++) {
              var e = entries[ei];
              if (!e || (e.type !== "select" && e.type !== "toggle")) continue;
              var clean = String(e.title || "").replace(/^[^一-鿿A-Za-z0-9]+/, "");
              if (clean !== "源站" && clean !== "平台" && clean !== "来源") continue;
              var val = discoverUi.infoMap && discoverUi.infoMap[e.title] != null
                ? discoverUi.infoMap[e.title]
                : (e.default != null ? e.default
                  : (Array.isArray(e.chars) && e.chars.length ? e.chars[0] : ""));
              fallbackPlatform = String(val || "").trim();
            }
            if (!fallbackPlatform && typeof sourceConfigOf === "function") {
              var conf = sourceConfigOf(app.state.states[activeId] || {});
              if (conf.discover_source) fallbackPlatform = String(conf.discover_source).trim();
              else if (conf.source && String(conf.source).indexOf(",") < 0) {
                fallbackPlatform = String(conf.source).trim();
              }
            }
          }
          var shownItems = b.items.slice(0, b.shown);
          h += shownItems.map(function (item) {
            return bookRowHtml(item, sourceName, { compact: true, platform: fallbackPlatform });
          }).join("");
          if (b.loadingMore) {
            h += '<p class="progress-line" style="justify-content:center;padding:16.2px 14.4px"><span class="disc-spinner" aria-hidden="true"></span>正在加载更多</p>';
          } else if (b.shown < b.items.length) {
            h += '<button type="button" class="btn-fill" data-disc-books-more="" style="display:block;margin:14.4px auto">显示更多（剩余 ' + (b.items.length - b.shown) + "）</button>";
          } else if (!b.done && !b.stale) {
            h += '<button type="button" class="btn-fill" data-disc-books-more="" style="display:block;margin:14.4px auto">加载更多</button>';
          } else {
            h += '<p class="disc-books-note">已经到底了</p>';
          }
          if (!b.loadingMore && (b.shown < b.items.length || (!b.done && !b.stale))) {
            h += '<div data-disc-books-sentinel="" aria-hidden="true" style="height:1px"></div>';
          }
        } else if (!b.loading && !b.error && showBooks) {
          h += '<p class="disc-books-note">「' + esc(tag.title) + '」暂时没有书籍。</p>';
        }
        return h + "</div>";
      }
      function bindDiscBooks(root) {
        if (!root) return;
        var b = discoverUi.books;
        /* 列表画出后后台预缓存这些书的章数（v1.58 孤岛式）：
           低优先级串行，不阻塞滚动/点击，书山源在队列内跳过。 */
        if (typeof queueDetailPrefetch === "function" && b.items.length && !b.stale) {
          queueDetailPrefetch(b.displaySourceId || discoverUi.sourceId, b.items.slice(0, b.shown));
        }
        if (b.obs) { b.obs.disconnect(); b.obs = null; }
        root.querySelectorAll(".book-row").forEach(function (row, i) {
          row.addEventListener("click", function () {
            var item = discoverUi.books.items[i];
            if (item) navigate({ name: "book", ref: itemToRef(discoverUi.books.displaySourceId || discoverUi.sourceId, item) });
          });
        });
        var more = root.querySelector("[data-disc-books-more]");
        if (more) more.addEventListener("click", function () { void loadMoreDiscBooks(); });
        var retry = root.querySelector("[data-disc-books-retry]");
        if (retry) retry.addEventListener("click", function () { void loadDiscBooks(true); });
        var sentinel = root.querySelector("[data-disc-books-sentinel]");
        if (sentinel && typeof IntersectionObserver === "function") {
          b.obs = new IntersectionObserver(function (entries) {
            if (entries.some(function (e) { return e.isIntersecting; })) void loadMoreDiscBooks();
          }, { rootMargin: "600px 0px" });
          b.obs.observe(sentinel);
        }
      }
      /* 只换书单区：选项行、搜索栏、滚动位置原样保留。 */
      function paintDiscBooks() {
        if (!discoverHost || !document.body.contains(discoverHost)) return;
        var box = discoverHost.querySelector(".disc-books");
        if (!box) { paintDiscover(); return; }
        var switching = discoverUi.loading || !!discoverUi.busyAction;
        var html = discBooksHtml(discoverUi.sourceId, switching);
        /* 同一份 HTML 不重复 innerHTML 替换（2026-12-26
           真机切榜单闪屏：每次替换封面重解码+行重排）。 */
        if (box.__discHtml === html) return;
        /* 列表本身没变、只是变淡/错误提示/加载态变了：原地
           改 class 和错误行，不整区 innerHTML（v1.61 七猫切
           榜单整区闪）。签名只含列表内容。 */
        var b = discoverUi.books;
        var sig = b.items.length
          ? b.displayKey + "|" + b.shown + "|" + b.items.length + "|" +
            (b.items[0].bookUrl || b.items[0].name || "") + "|" +
            (b.items[Math.min(b.shown, b.items.length) - 1].bookUrl ||
             b.items[Math.min(b.shown, b.items.length) - 1].name || "") +
            "|" + (b.loadingMore ? 1 : 0) + (b.done ? 1 : 0)
          : "";
        var inner = box.querySelector(".disc-books-inner");
        if (sig && box.__discSig === sig && inner &&
            inner.querySelectorAll(".book-row").length) {
          box.__discHtml = html;
          var dim = (b.loading && b.stale) || (switching && b.stale);
          inner.classList.toggle("disc-switching", !!dim);
          var oldErr = inner.querySelector(".disc-books-err");
          if (b.error && !b.loading) {
            if (!oldErr) {
              var errDiv = document.createElement("div");
              errDiv.className = "disc-books-err disc-books-err-inline";
              errDiv.innerHTML = '<span class="err-text">加载失败，仍显示上次列表</span>' +
                '<button type="button" class="btn-fill" data-disc-books-retry="">重试</button>';
              inner.insertBefore(errDiv, inner.firstChild);
              errDiv.querySelector("[data-disc-books-retry]")
                .addEventListener("click", function () { void loadDiscBooks(true); });
            }
          } else if (oldErr) {
            oldErr.remove();
          }
          return;
        }
        box.__discSig = sig;
        box.__discHtml = html;
        box.innerHTML = html;
        bindDiscBooks(box);
      }
      async function loadDiscBooks(fresh) {
        var tag = discoverUi.selTag, b = discoverUi.books;
        if (!tag) return;
        var key = discTagKey(tag);
        /* 快速连切标签：新标签 supersede 正在加载的旧标签
           （seq 作废旧结果），不被 b.loading 挡住后停在
           旧列表/骨架上。 */
        if (b.loading && b.key === key && !fresh) return;
        b.key = key;
        b.loading = true;
        b.error = "";
        /* 切标签先画该标签缓存榜单（v1.59），后台再拉新
           列表替换；没缓存才走旧的变淡等待。 */
        var hadCache = false;
        if (!fresh && b.displayKey !== key) {
          try {
            var multi = JSON.parse(storageGet("novelreader.discBooksMulti.v1") || "null") || {};
            var hit = multi["list|" + tag.sourceId + "|" + tag.url];
            if (hit && Array.isArray(hit.items) && hit.items.length) {
              b.items = hit.items;
              b.page = typeof hit.page === "number" && hit.page > 0 ? hit.page : 1;
              b.done = !!hit.done;
              b.shown = 20;
              b.displayKey = key;
              b.displaySourceId = tag.sourceId;
              hadCache = true;
              discBeacon("discover-books-tag-cache-" + b.items.length);
            }
          } catch (e) { /* 缓存坏了走网络 */ }
        }
        /* 有旧列表时保留旧列表只变淡（stale），新列表回来
           一次替换；不再先清 stale 重绘骨架（真机闪屏）。 */
        b.stale = !hadCache && b.items.length > 0 && b.displayKey !== key;
        var seq = ++b.seq;
        if (b.items.length && discoverHost) {
          var inner = discoverHost.querySelector(".disc-books-inner");
          if (inner) inner.classList.add("disc-switching");
          else paintDiscBooks();
        } else {
          paintDiscBooks();
        }
        try {
          var outcome = await run(tag.sourceId, "fetchList",
            { url: tag.url, ruleSet: "ruleExplore", page: 1 },
            { timeoutMs: 60000, fresh: !!fresh });
          if (seq !== b.seq || discTagKey(discoverUi.selTag) !== key) return;
          b.items = (outcome.value.books || []).map(function (it) {
            return (it && typeof it.intro === "string" && it.intro.length > 400)
              ? Object.assign({}, it, { intro: it.intro.slice(0, 400) }) : it;
          });
          b.page = 1;
          b.done = !b.items.length;
          b.shown = hadCache ? Math.max(20, Math.min(b.shown, b.items.length)) : 20;
          b.stale = false;
          b.displayKey = key;
          b.displaySourceId = tag.sourceId;
          saveDiscBooksCache();
          discBeacon("discover-books-paint-" + Math.min(b.shown, b.items.length) + "-" + b.items.length);
        } catch (e) {
          if (seq !== b.seq || discTagKey(discoverUi.selTag) !== key) return;
          b.error = discoverErrorText(e);
          /* 失败保留旧列表且恢复全亮（v1.61），错误只是一行
             提示，不清空、不一直变淡。 */
          b.stale = false;
        } finally {
          if (seq === b.seq) {
            b.loading = false;
            paintDiscBooks();
          }
        }
      }
      async function loadMoreDiscBooks() {
        var tag = discoverUi.selTag, b = discoverUi.books;
        if (!tag || b.loading || b.loadingMore || b.stale) return;
        if (b.shown < b.items.length) {
          b.shown = Math.min(b.items.length, b.shown + 20);
          paintDiscBooks();
          return;
        }
        if (b.done) return;
        b.loadingMore = true;
        paintDiscBooks();
        var key = discTagKey(tag);
        try {
          var outcome = await run(tag.sourceId, "fetchList",
            { url: tag.url, ruleSet: "ruleExplore", page: b.page + 1 },
            { timeoutMs: 60000 });
          if (discTagKey(discoverUi.selTag) !== key) return;
          var books = outcome.value.books || [];
          if (!books.length) b.done = true;
          else {
            b.items = b.items.concat(books.map(function (it) {
              return (it && typeof it.intro === "string" && it.intro.length > 400)
                ? Object.assign({}, it, { intro: it.intro.slice(0, 400) }) : it;
            }));
            b.page += 1;
            b.shown = Math.min(b.items.length, b.shown + 20);
          }
          saveDiscBooksCache();
        } catch (e) {
          notify(discoverErrorText(e));
        } finally {
          b.loadingMore = false;
          paintDiscBooks();
        }
      }
      /* 选定标签：高亮原地切换（选中标签不在平铺行里时才局部
         重绘把选中项补显），书单在标签行下局部刷新。 */
      function pickDiscTag(entry, group, sourceId) {
        discBeacon("discover-pick-tag");
        var tag = { title: String(entry.title || ""), url: String(entry.url || ""),
          group: String(group || ""), sourceId: sourceId };
        var same = discTagKey(discoverUi.selTag) === discTagKey(tag);
        discoverUi.selTag = tag;
        /* 切到不同标签时不清 stale（v1.61）：先变亮再变淡
           本身就是一闪。needLoad 时下面统一置 stale。 */
        if (same) discoverUi.books.stale = false;
        saveUiSession({ discoverSelTag: tag });
        saveDiscoverUi();
        var chipShown = false;
        if (discoverHost) {
          discoverHost.querySelectorAll(".disc-tags-row [data-link]").forEach(function (x) {
            var on = x.getAttribute("data-link") === tag.url;
            x.classList.toggle("on", on);
            if (on) chipShown = true;
          });
        }
        restoreDiscBooksFromCache();
        var needLoad = discoverUi.books.displayKey !== discTagKey(tag) || !!discoverUi.books.error;
        /* 点分类不闪：旧书单先变淡留着（stale），选中项不在平铺行
           时先局部补显、再启动加载——旧版先 loadDiscBooks 画骨架/
           变淡、紧接着 paintDiscover 整页重绘，就是先闪一下再出
           骨架屏。同一帧内完成两步，浏览器只画最终画面一帧：
           有旧书单时全程是旧书单变淡，新书单到位一次替换。 */
        if (needLoad && discoverUi.books.items.length) discoverUi.books.stale = true;
        if (!chipShown) paintDiscover();
        if (needLoad) void loadDiscBooks(false);
        else if (chipShown) paintDiscBooks();
        /* 书单区不在视口内时平滑滚到标签行下方，不硬跳。 */
        if (discoverHost) {
          var box = discoverHost.querySelector(".disc-books");
          var scroller = discoverHost.closest ? discoverHost.closest("main") : null;
          if (box && scroller) {
            var rect = box.getBoundingClientRect();
            if (rect.top > window.innerHeight - 160) {
              scroller.scrollTo({ top: scroller.scrollTop + rect.top - 140, behavior: "smooth" });
            }
          }
        }
        return same;
      }
      /* 换来源/分类/书源后旧标签链接失效：清掉选中标签，旧书单
         在切换期间变淡留着，新标签行到位后随局部重绘消失。 */
      function clearDiscTag(keepStale) {
        if (!discoverUi.selTag && !discoverUi.books.items.length) return;
        discoverUi.selTag = null;
        saveUiSession({ discoverSelTag: null });
        saveDiscoverUi();
        discoverUi.books.seq++;
        discoverUi.books.loading = false;
        discoverUi.books.error = "";
        if (keepStale && discoverUi.books.items.length) discoverUi.books.stale = true;
        else {
          discoverUi.books.stale = false;
          discoverUi.books.items = [];
          discoverUi.books.displayKey = "";
          discoverUi.books.key = "";
        }
      }
      function renderDiscover() {
        var sources = app.state.sources;
        var list = explorableSources();
        var wrap = el('<div class="disc-page"></div>');
        if (!list.length) {
          var noSrc = sources.length === 0;
          var box = el(emptyStateHtml("compass",
            noSrc ? "还没有书源" : "还没有可用的发现页书源",
            noSrc ? "X说不自带书源，去「我的」导入你自己的书源后，这里就能切换平台和分类了。" : "去「我的」页导入或启用一个带发现页的书源。",
            "去导入书源", ""));
          box.querySelector('[data-act="go"]').addEventListener("click", function () { goTab("mine"); });
          if (uiSession.discSheet) saveUiSession({ discSheet: null });
          wrap.appendChild(box);
          discoverHost = wrap;
          return wrap;
        }
        var active = list.filter(function (s) { return s.id === discoverUi.sourceId; })[0] || list[0];
        discoverUi.sourceId = active.id;
        hydrateDiscoverFromCache();
        var entries = discoverUi.entries;
        var controls = entries.filter(function (e) { return e.type === "text" || e.type === "button" || e.type === "select" || e.type === "toggle"; });
        var links = entries.filter(function (e) { return !(e.type === "text" || e.type === "button" || e.type === "select" || e.type === "toggle"); });
        var hasContent = entries.length > 0;
        /* 正在切换平台/加载新内容且页面上已有内容时，旧内容不突然消失、
           也不整页重画闪烁：控件区和分类区轻轻变淡（CSS opacity 过渡），
           新内容到位后由 paintDiscover 淡入衔接。 */
        var switching = hasContent && !discNoDim && (discoverUi.loading || !!discoverUi.busyAction);

        /* 排列（2026-12-12 真机反馈）：搜索栏在最顶（输入框 +
           搜索 + 刷新同一行），下面一组选项行逐行排——书源 →
           分类 → 来源（平台）→ 标签，左名称右选项，选中蓝色
           （.chip.on），选项多的行尾「更多」收进底部弹层；
           书源自带的文本/按钮控件排在这组行之后。切换时搜索
           栏与书源行稳住不动，分类/来源/标签行轻轻变淡
           （.disc-dim-row，见 dimDiscContent）。 */
        var SRC_VISIBLE = 3;
        var shownSources = list.slice(0, SRC_VISIBLE);
        if (shownSources.indexOf(active) < 0) shownSources.push(active);
        /* 标签条目先算好：标签行要和书源/分类/来源排进同一组
           选项行，不再隔着加载行单独成区。带 url 的条目是可选
           标签，无 url 的是分组标题，整行条目是说明。 */
        var tagItems = [];
        var noteEntries = [];
        if (hasContent) {
          var curGroupTitle = "";
          links.forEach(function (entry) {
            var ebasis = entry.style && entry.style.layout_flexBasisPercent;
            if (!entry.url) {
              curGroupTitle = entry.title;
            } else if (ebasis && ebasis >= 0.99) {
              noteEntries.push(entry);
              curGroupTitle = "";
            } else {
              tagItems.push({ entry: entry, group: curGroupTitle });
            }
          });
        }
        var dimRowCls = "ctrl-row disc-dim-row" + (switching ? " disc-switching" : "");
        wrap._discSourceId = active.id;
        /* 书源自带的「关键词」文本框不再显示（2026-12-13 真机
           反馈：和顶部搜索框重复）：顶部搜索框就是唯一的关键词
           输入，输入/点按钮时同步进这个字段的 infoMap，
           「多源站搜索」照常拿到关键词。旧版在关键词框里存的
           词先搬到顶部搜索框显示，不让它变成看不见的搜索词。 */
        function isKeywordCtrl(entry) {
          return entry.type === "text" && /关键词/.test(String(entry.title || ""));
        }
        if (!discoverUi.infoMap["__app_search__"]) {
          controls.forEach(function (entry) {
            if (isKeywordCtrl(entry) && discoverUi.infoMap[entry.title]) {
              discoverUi.infoMap["__app_search__"] = discoverUi.infoMap[entry.title];
            }
          });
        }
        var h = '<form class="disc-search" style="margin:0"><div class="search-row"><label class="search-box">' + icon("search", 16.8) +
          '<span class="sr-only">搜索书名或作者</span><input id="disc-kw" type="text" placeholder="搜索书名或作者" value="' + esc(discoverUi.infoMap["__app_search__"] || "") + '"></label>' +
          '<button type="submit" class="search-btn">搜索</button>' +
          '<button type="button" class="icon-btn-fill" data-act="refresh" aria-label="刷新发现页">' + icon("refresh", 16.8) + "</button></div></form>";
        h += '<div class="disc-controls" style="padding-top:0">';
        h += '<div class="ctrl-row"><span class="ctrl-label">书源</span><div class="ctrl-chips">' + shownSources.map(function (src) {
          return '<button type="button" class="chip' + (active.id === src.id ? " on" : "") + '" data-src="' + esc(src.id) + '">' + esc(sourceDisplayName(src)) + "</button>";
        }).join("") +
          (list.length > SRC_VISIBLE
            ? '<button type="button" class="chip disc-more" data-more-src="">更多' + icon("chevronDown", 13.2) + "</button>"
            : "") +
          "</div></div>";
        var extrasHtml = "";
        if (controls.length) {
          /* 书源自带文本输入框排到选项行组之后，不打断
             书源/分类/来源/标签四行；「关键词」框除外——顶部
             已有搜索框，它不再重复出现（见 isKeywordCtrl）。 */
          controls.forEach(function (entry) {
            if (entry.type === "text" && !isKeywordCtrl(entry)) {
              extrasHtml += '<div class="' + dimRowCls + '"><span class="ctrl-label"></span><input class="field-input" style="flex:1;min-width:0;height:32.4px;font-size:12.6px" data-ctrl-text="' + esc(entry.title) + '" placeholder="' + esc(entry.title) + '" aria-label="' + esc(entry.title) + '" value="' + esc(discoverUi.infoMap[entry.title] || "") + '"></div>';
            }
          });
          /* select/toggle 控件分两层：标题是「源站/平台/来源」的那个是
             看书平台，单独排在分类下面（用户要的顺序：分类 → 来源）；
             其余都是分类类控件，先排。每行只平铺前几个选项，当前选中
             项不在平铺里时补显，剩下的收进行尾「更多」，点开底部弹层
             选——选项再多页面也不臃肿、不慢。 */
          var selCtrls = controls.map(function (e, i) { return { e: e, i: i }; }).filter(function (x) { return x.e.type === "select" || x.e.type === "toggle"; });
          function ctrlCleanLabel(entry) { return String(entry.title || "").replace(/^[^\u4e00-\u9fa5A-Za-z0-9]+/, "") || String(entry.title || ""); }
          function isPlatformCtrl(x) { var l = ctrlCleanLabel(x.e); return l === "源站" || l === "平台" || l === "来源"; }
          var platformCtrl = null;
          selCtrls.forEach(function (x) { if (!platformCtrl && isPlatformCtrl(x)) platformCtrl = x; });
          var catCtrls = selCtrls.filter(function (x) { return x !== platformCtrl; });
          function ctrlRowHtml(x, visibleCount) {
            var entry = x.e;
            var chars = Array.isArray(entry.chars) ? entry.chars.map(String) : [];
            var value = discoverUi.infoMap[entry.title] != null ? discoverUi.infoMap[entry.title] : (entry.default != null ? entry.default : (chars[0] || ""));
            var shown = chars.slice(0, visibleCount);
            if (value && chars.indexOf(value) >= 0 && shown.indexOf(value) < 0) shown.push(value);
            var row = '<div class="' + dimRowCls + '"><span class="ctrl-label">' + esc(ctrlCleanLabel(entry)) + '</span><div class="ctrl-chips">' + shown.map(function (c) {
              return '<button type="button" class="chip' + (c === value ? " on" : "") + '" data-ctrl="' + x.i + '" data-val="' + esc(c) + '"' + (discoverUi.busyAction ? " disabled" : "") + ">" + esc(c) + "</button>";
            }).join("");
            if (chars.length > visibleCount) {
              row += '<button type="button" class="chip disc-more" data-more="' + x.i + '"' + (discoverUi.busyAction ? " disabled" : "") + ">更多" + icon("chevronDown", 13.2) + "</button>";
            }
            return row + "</div></div>";
          }
          catCtrls.forEach(function (x) { h += ctrlRowHtml(x, 4); });
          if (platformCtrl) h += ctrlRowHtml(platformCtrl, 4);
          /* 书源自带按钮只留「书源设置」和「多源站搜索」
             （2026-12-13 真机反馈）：搜索/刷新顶部已有，登录
             在书源管理/配置书源里有，前往社区/前往书城/分类
             标签筛选都去掉。两个都没有的书源整行不出现。 */
          var btns = controls.map(function (e, i) { return { e: e, i: i }; }).filter(function (x) {
            return x.e.type === "button" && /书源设置|多源站搜索/.test(String(x.e.title || ""));
          });
          if (btns.length) {
            extrasHtml += '<div class="' + dimRowCls + '"><span class="ctrl-label"></span><div class="ctrl-chips">' + btns.map(function (x) {
              return '<button type="button" class="chip" data-ctrl-btn="' + x.i + '"' + (discoverUi.busyAction ? " disabled" : "") + ">" + esc(discoverUi.busyAction === x.e.title ? "处理中…" : x.e.title) + "</button>";
            }).join("") + "</div></div>";
          }
        }
        if (tagItems.length) {
          /* 标签行平铺前 4 个 + 更多（参考截图）；已选中的标签
             不在平铺里时补显并浅蓝高亮，其余收进更多菜单。 */
          var TAG_VISIBLE = 4;
          var shownTags = tagItems.slice(0, TAG_VISIBLE);
          var selTag = discoverUi.selTag;
          if (selTag && selTag.sourceId === active.id &&
              !shownTags.some(function (t) { return t.entry.url === selTag.url; })) {
            var selItem = tagItems.filter(function (t) { return t.entry.url === selTag.url; })[0];
            if (selItem) shownTags.push(selItem);
          }
          h += '<div class="' + dimRowCls + ' disc-tags-row"><span class="ctrl-label">标签</span><div class="ctrl-chips">';
          shownTags.forEach(function (t) {
            var on = selTag && selTag.sourceId === active.id && selTag.url === t.entry.url;
            h += '<button type="button" class="chip' + (on ? " on" : "") + '" data-link="' + esc(t.entry.url) + '" data-title="' + esc(t.entry.title) + '" data-group="' + esc(t.group || "") + '">' + esc(t.entry.title) + "</button>";
          });
          if (tagItems.length > TAG_VISIBLE) {
            h += '<button type="button" class="chip disc-more" data-more-tags="">更多' + icon("chevronDown", 13.2) + "</button>";
          }
          h += "</div></div>";
        }
        h += extrasHtml + "</div>";
        if (!hasContent && discoverUi.loading) {
          h += '<div aria-hidden="true">' + [0, 1, 2, 3].map(function () { return '<div class="skel-row"><div class="skel animate-pulse"></div><div class="skel animate-pulse"></div><div class="skel animate-pulse"></div></div>'; }).join("") + "</div>";
        }
        if (!discoverUi.loading && discoverUi.error && !hasContent) {
          h += '<div style="padding:28.8px 14.4px;text-align:center"><p class="err-text" style="font-size:12.6px;line-height:21.6px">' + esc(discoverUi.error) + '</p><button type="button" class="btn-fill" data-act="retry" style="margin-top:10.8px;height:36px;min-height:0;padding:0 21.6px;font-size:12.6px">重试</button></div>';
        }
        /* 完全无缓存且自动加载已试过一次（失败或途中重载）：
           不再自动重跑，留一个手动加载入口，页面不空白。 */
        if (!discoverUi.loading && !discoverUi.error && !hasContent &&
            discoverUi.autoAttempted[active.id]) {
          h += '<div style="padding:28.8px 14.4px;text-align:center"><p style="font-size:12.6px;color:var(--dim)">发现页还没有加载出来。</p><button type="button" class="btn-fill" data-act="retry" style="margin-top:10.8px;height:36px;min-height:0;padding:0 21.6px;font-size:12.6px">加载发现页</button></div>';
        }
        if (discoverUi.error && hasContent) {
          h += '<p style="padding:0 16px 3.6px;font-size:11.4px;color:var(--accent)">更新失败：' + esc(discoverUi.error) + "（正在显示上次的内容）</p>";
        }
        if (hasContent) {
          /* 「正在加载」行在选项行组下方：平时藏着不占位，切换
             进行中才显示，markDiscBusy 也会在原地把它亮出来。 */
          h += '<div class="disc-loading' + (switching ? " show" : "") + '" role="status"><span class="disc-spinner" aria-hidden="true"></span>正在加载</div>';
          /* 书籍直接在标签行下面显示（选定标签后局部刷新此区）。
             没选标签时 discBooksHtml 返回空串，.disc-books:empty
             整块隐藏（节点留着给 paintDiscBooks 原地刷新），
             不再在筛选卡下面留一条空白毛玻璃框。 */
          h += '<div class="disc-books">' + discBooksHtml(active.id, switching) + "</div>";
          /* 说明区同理：没有非空说明、也不是「无分类」提示时
             整块不渲染，不留第二个空白框；书单直接接在筛选卡
             下面。 */
          var notes = noteEntries.filter(function (entry) { return String(entry.title || "").trim(); });
          var noLinksNote = !links.length && !discoverUi.loading;
          if (notes.length || noLinksNote) {
            h += '<div class="disc-links' + (switching ? " disc-switching" : "") + '">';
            notes.forEach(function (entry) { h += '<div class="disc-note">' + esc(entry.title) + "</div>"; });
            if (noLinksNote) h += '<p style="width:100%;padding:28.8px 0;text-align:center;font-size:12.6px;color:var(--dim)">这个书源暂时没有返回发现分类。</p>';
            h += "</div>";
          }
        }
        wrap.innerHTML = h;
        bindDiscBooks(wrap.querySelector(".disc-books"));

        var spinBtn = wrap.querySelector('[data-act="refresh"] svg');
        if (spinBtn && discoverUi.loading) spinBtn.classList.add("animate-spin");
        var refreshBtn = wrap.querySelector('[data-act="refresh"]');
        refreshBtn.disabled = discoverUi.loading;
        refreshBtn.addEventListener("click", function () { void loadDiscover(true); });
        var retryBtn = wrap.querySelector('[data-act="retry"]');
        if (retryBtn) retryBtn.addEventListener("click", function () { void loadDiscover(true); });
        function switchSource(targetId) {
            if (targetId === discoverUi.sourceId) return;
            discBeacon("discover-pick-source");
            /* 先在原地给反馈：点中的书源立刻高亮、旧内容轻轻变淡，等这
               一帧真正画上屏再换内容——点下去立刻有反应，不会冻住半天
               然后整页猛地跳变。 */
            (discoverHost || wrap).querySelectorAll("[data-src]").forEach(function (x) { x.classList.toggle("on", x.getAttribute("data-src") === targetId); });
            dimDiscContent();
            requestAnimationFrame(function () {
              requestAnimationFrame(function () {
                if (!discoverHost || !document.body.contains(discoverHost)) return;
                discoverUi.sourceId = targetId;
                clearDiscTag(false);
                discoverUi.cacheKey = "";
                discoverUi.lastCacheBeacon = "";
                saveUiSession({ discSheet: null });
                saveDiscoverUi();
                discoverUi.entries = [];
                discoverUi.openGroup = -1;
                discoverUi.loadedKey = "";
                hydrateDiscoverFromCache();
                /* 切到的书源有缓存就直接用缓存定稿，不再自动刷新一遍；
                   完全没缓存才加载。换源属于内容整批更换，重绘走淡入。 */
                if (!discoverUi.entries.length) void loadDiscover(false);
                else discFadeNext = true;
                paintDiscover();
              });
            });
        }
        wrap.querySelectorAll("[data-src]").forEach(function (b) {
          b.addEventListener("click", function () { switchSource(b.getAttribute("data-src")); });
        });
        var kwInput = wrap.querySelector("#disc-kw");
        /* 顶部搜索框同步进书源隐藏的「关键词」字段：
           「多源站搜索」读的是那个字段，框去掉后靠这里喂词。 */
        function syncKeywordCtrl() {
          discoverUi.infoMap["__app_search__"] = kwInput.value;
          controls.forEach(function (entry) {
            if (isKeywordCtrl(entry)) discoverUi.infoMap[entry.title] = kwInput.value;
          });
        }
        kwInput.addEventListener("input", function () { syncKeywordCtrl(); saveDiscoverUi(); });
        wrap.querySelector("form").addEventListener("submit", function (e) {
          e.preventDefault();
          var kw = (discoverUi.infoMap["__app_search__"] || "").trim();
          if (kw) { navigate({ name: "search", sourceId: active.id, keyword: kw }); }
        });
        wrap.querySelectorAll("[data-ctrl-text]").forEach(function (input) {
          input.addEventListener("input", function () { discoverUi.infoMap[input.getAttribute("data-ctrl-text")] = input.value; saveDiscoverUi(); });
        });
        async function runControl(entry, map) {
          if (!entry.action) return;
          /* 跑书源动作前再同步一次关键词（顶部搜索框的当前值
             为准），map 是调用方拍的快照，要一起改。 */
          syncKeywordCtrl();
          controls.forEach(function (e2) {
            if (isKeywordCtrl(e2)) map[e2.title] = kwInput.value;
          });
          discoverUi.busyAction = entry.title;
          /* 不整页重画来表达「处理中」：整页重建又慢又闪。只在现有 DOM
             上把内容区变淡、选项禁用、刷新图标转起来、下方空白处亮出
             「正在加载」，然后让出一帧把这份反馈画上屏，再开始跑书源
             脚本——脚本执行会长时间占住主线程，不让出这一帧，用户点下
             去就只看到画面冻住、半天后猛地跳变（卡顿 + 闪屏的来源）。 */
          markDiscBusy();
          await nextFrame();
          try { await run(active.id, "action", { code: entry.action, infoMap: map }, { timeoutMs: 120000 }); }
          catch (e) { /* 错误已由 toast 呈现 */ }
          finally {
            discoverUi.busyAction = "";
            /* 动作期间触发了发现加载的，由那轮加载的收尾重绘负责画出
               最终状态（busyAction 已清，画出来就是可用状态）；没有触
               发加载才自己重绘一次，清掉忙碌态。 */
            if (!discoverUi.loading) {
              clearDiscBusy();
              if (discoverUi.books.stale) paintDiscBooks();
            }
          }
        }
        wrap.querySelectorAll("[data-ctrl]").forEach(function (b) {
          b.addEventListener("click", function () {
            var entry = controls[Number(b.getAttribute("data-ctrl"))];
            var chars = Array.isArray(entry.chars) ? entry.chars.map(String) : [];
            var cur = discoverUi.infoMap[entry.title] != null ? discoverUi.infoMap[entry.title] : (entry.default != null ? entry.default : (chars[0] || ""));
            var nextValue = b.getAttribute("data-val");
            if (entry.type === "toggle") {
              var idx = chars.indexOf(cur);
              nextValue = chars[(idx + 1) % chars.length] || nextValue;
            }
            if (nextValue !== cur) clearDiscTag(true);
            discoverUi.infoMap[entry.title] = nextValue;
            saveDiscoverUi();
            discBeacon("discover-pick-" +
              (/源站|平台|来源/.test(String(entry.title || "")) ? "platform" : "ctrl"));
            /* 选中态先在原地切换：点中哪个，哪个立刻高亮并带上选中阴影，
               不等整页重画——点按反馈即时，页面才不显得卡。 */
            var chipsBox = b.closest ? b.closest(".ctrl-chips") : null;
            if (chipsBox) chipsBox.querySelectorAll("[data-ctrl]").forEach(function (x) {
              x.classList.toggle("on", x.getAttribute("data-val") === nextValue);
            });
            if (entry.action) void runControl(entry, Object.assign({}, discoverUi.infoMap));
            else if (discoverUi.books.stale) paintDiscBooks();
            /* 无脚本动作的选项：值已存下、高亮已在原地切换，不需要为了
               挪一个高亮把整页推倒重画（那正是点一下闪一下的来源）。 */
          });
        });
        wrap.querySelectorAll("[data-ctrl-btn]").forEach(function (b) {
          b.addEventListener("click", function () {
            var entry = controls[Number(b.getAttribute("data-ctrl-btn"))];
            void runControl(entry, Object.assign({}, discoverUi.infoMap));
          });
        });
        /* 「更多」锚点弹出菜单（参考 App）：点来源/标签/分类/书源
           行尾的「更多」，直接在更多按钮旁边弹出纵向菜单，菜单内
           上下滑动选择，点菜单外关闭。标签菜单两级：先分组
           （分类/角色/情节/风格/题材…，每项右侧 >），点分组在
           分组菜单旁边叠着弹出二级选项（顶部分组名 + 向下箭头，
           点它收起二级回分组层），选定具体标签关闭全部菜单、
           书籍在标签行下显示。
           菜单只盖一层浮层、淡入淡出，发现页不重绘、不闪；
           菜单状态不做重载恢复（旧版底部弹层记录直接清掉）。 */
        if (uiSession.discSheet) saveUiSession({ discSheet: null });
        function openDiscPop(anchorBtn, kind, firstLevel) {
          if (overlayRoot.firstChild) closeOverlay();
          discBeacon("discover-more-pop-" + kind);
          var rect = anchorBtn.getBoundingClientRect();
          var mask = el('<div class="disc-pop-mask"></div>');
          var pop = el('<div class="disc-pop" role="menu" aria-label="更多选项"></div>');
          mask.appendChild(pop);
          overlayRoot.appendChild(mask);
          /* 菜单打开期间底下书单保留可见、只靠 mask 半透明遮罩
             变暗（v1.54 隐藏封面墙成大片白屏，视觉不可接受）。
             防退出靠菜单实色卡面 + 菜单项 content-visibility，
             不卸载/不隐藏封面。 */
          var closed = false;
          function closePop() {
            if (closed) return;
            closed = true;
            document.removeEventListener("keydown", onKey, true);
            window.removeEventListener("resize", closePop);
            mask.classList.add("closing");
            mask.querySelectorAll(".disc-pop").forEach(function (p) { p.classList.add("closing"); });
            window.setTimeout(function () {
              if (mask.parentNode === overlayRoot) overlayRoot.removeChild(mask);
            }, 170);
          }
          function onKey(e) { if (e.key === "Escape") closePop(); }
          document.addEventListener("keydown", onKey, true);
          window.addEventListener("resize", closePop);
          mask.addEventListener("click", function (e) { if (e.target === mask) closePop(); });
          /* 菜单外滑动不带动底下页面；一级、二级菜单内都放行原生
             纵向滚动，边界靠 overscroll contain 不传给背景页。
             旧版只放行一级 pop，二级 pop2 内的 touchmove 被这里
             preventDefault，真机上二级菜单完全滑不动。 */
          mask.addEventListener("touchmove", function (e) {
            var inPop = e.target && e.target.closest ? e.target.closest(".disc-pop") : null;
            if (!inPop) e.preventDefault();
          }, { passive: false });
          var api = { close: closePop, pushLevel: pushLevel };
          /* 菜单可用区下界 = 底栏上沿 - 12px，绝不盖底栏（真机
             截图里二级菜单伸到底部盖住底栏、最后一项被截断）。
             旧版 popMaxHeight 用 bottomLimit-12 当上限、没扣菜单
             自己的 top，锚点越低菜单越容易冲过下界。底栏量不到
             （隐藏/异常）时按底栏高 + 安全区预留 96px 兜底。
             视口高取 visualViewport，WKWebView 里 innerHeight
             偶尔含被遮区域。 */
          function viewportBox() {
            var vv = window.visualViewport;
            if (vv && vv.height > 0) return { top: vv.offsetTop || 0, height: vv.height, width: vv.width || window.innerWidth };
            return { top: 0, height: window.innerHeight, width: window.innerWidth };
          }
          function popBottomLimit() {
            var box = viewportBox();
            var viewBottom = box.top + box.height;
            var nav = document.querySelector(".tabbar");
            if (nav) {
              var navRect = nav.getBoundingClientRect();
              if (navRect.top > box.top + 160 && navRect.top < viewBottom) {
                return Math.min(viewBottom - 12, navRect.top - 12);
              }
            }
            return viewBottom - 96;
          }
          /* 给菜单算死几何：top 在期望位置（更多按钮下方/一级
             菜单旁），max-height = 下界 - top（再封顶 648 与
             视口 72%），height 写成 min(内容自然高, max-height)
             的明确像素——flex 列 + 内层滚动在 iOS 上靠明确高度
             才稳，不赌 max-height 下子层收缩。期望 top 太低、
             剩余高度不足 320 时把 top 上移，下界永不突破。 */
          function layoutPop(popEl, desiredTop, desiredLeft) {
            var box = viewportBox();
            var bottomLimit = popBottomLimit();
            var topLimit = box.top + 12;
            popEl.style.height = "auto";
            popEl.style.maxHeight = "none";
            var naturalH = popEl.offsetHeight;
            var popW = popEl.offsetWidth;
            var capH = Math.min(648, Math.round(box.height * 0.72));
            var wantH = Math.min(naturalH, capH);
            var top = Math.max(topLimit, desiredTop);
            if (bottomLimit - top < Math.min(wantH, 320)) {
              top = Math.max(topLimit, bottomLimit - Math.min(wantH, 320));
            }
            var maxH = Math.max(120, Math.min(capH, bottomLimit - top));
            var height = Math.min(wantH, maxH);
            /* 内容比可用区还矮时贴期望 top；被下界顶住时以
               下界为准回算 top，保证 bottom <= bottomLimit。 */
            if (top + height > bottomLimit) top = Math.max(topLimit, bottomLimit - height);
            popEl.style.left = Math.max(12, Math.min(desiredLeft, box.width - popW - 12)) + "px";
            popEl.style.top = Math.round(top) + "px";
            popEl.style.maxHeight = Math.round(maxH) + "px";
            popEl.style.height = Math.round(height) + "px";
            var r = popEl.getBoundingClientRect();
            discBeacon("discover-pop-geom-" + kind + "-" + Math.round(r.top) +
              "-" + Math.round(r.bottom) + "-" + Math.round(bottomLimit));
            return r;
          }
          /* 菜单贴着更多按钮：右边缘与按钮对齐、优先在按钮下方
             弹出，下方空间明显不足才翻到上方。 */
          function positionPop() {
            var bottomLimit = popBottomLimit();
            var belowTop = rect.bottom + 6;
            var spaceBelow = bottomLimit - belowTop;
            var spaceAbove = rect.top - 18;
            var desiredTop = belowTop;
            if (spaceBelow < 240 && spaceAbove > spaceBelow) {
              desiredTop = Math.max(12, rect.top - 6 - Math.min(648, spaceAbove));
            }
            layoutPop(pop, desiredTop, rect.right - pop.offsetWidth);
          }
          function fillPop(popEl, level, onBack) {
            /* 标题行固定在滚动区外，选项进内层独立滚动 div
               （.disc-pop-scroll）：滚动容器不带毛玻璃、不带
               吸顶元素，iOS 原生滑动 + 惯性才可靠。 */
            var h = "";
            if (level.head) {
              h += '<button type="button" class="disc-pop-head" data-pop-back=""><span>' +
                esc(level.head) + "</span>" + icon("chevronDown", 16.2) + "</button>";
            }
            h += '<div class="disc-pop-scroll">';
            level.items.forEach(function (it, i) {
              h += '<button type="button" role="menuitem" class="disc-pop-item' + (it.on ? " on" : "") +
                '" data-pop-item="' + i + '"><span class="disc-pop-label">' + esc(it.label) + "</span>" +
                (it.chev ? icon("chevronRight", 16.2) : "") + "</button>";
            });
            popEl.innerHTML = h + "</div>";
            var scroller = popEl.querySelector(".disc-pop-scroll");
            if (scroller) {
              scroller.scrollTop = 0;
              /* 菜单滑动不再发信标：滑动中每 400ms 一次网络信标
                 叠加合成峰值，已确认滑动可用，撤掉。 */
            }
            var back = popEl.querySelector("[data-pop-back]");
            if (back && onBack) back.addEventListener("click", onBack);
            popEl.querySelectorAll("[data-pop-item]").forEach(function (b) {
              b.addEventListener("click", function () {
                var it = level.items[Number(b.getAttribute("data-pop-item"))];
                if (it.leaf) discBeacon("discover-more-pick");
                it.onPick(api);
              });
            });
          }
          /* 二级菜单在分组菜单旁边叠着弹出（参考截图：二级卡片
             盖住一级大半、一级顶部边缘还露着），不替换一级内容；
             点二级顶部分组名收起二级、回到分组层，选定具体标签
             关闭全部菜单。几何与一级同一套 layoutPop：top 在
             一级下方 12px 起、高度受底栏上沿硬限，锚点偏低就
             上移，绝不伸进底栏。 */
          function pushLevel(level) {
            var pop2 = el('<div class="disc-pop disc-pop-sub" role="menu" aria-label="更多选项"></div>');
            mask.appendChild(pop2);
            fillPop(pop2, level, function () {
              pop2.classList.add("closing");
              window.setTimeout(function () {
                if (pop2.parentNode === mask) mask.removeChild(pop2);
              }, 170);
            });
            var first = pop.getBoundingClientRect();
            layoutPop(pop2, first.top + 12, first.left - 16);
          }
          fillPop(pop, firstLevel, null);
          positionPop();
          return api;
        }
        function applyControlValue(entry, nextValue) {
          var cur = discoverUi.infoMap[entry.title] != null ? discoverUi.infoMap[entry.title]
            : (entry.default != null ? entry.default : "");
          if (nextValue !== cur) clearDiscTag(true);
          discoverUi.infoMap[entry.title] = nextValue;
          saveDiscoverUi();
          discBeacon("discover-pick-" +
            (/源站|平台|来源/.test(String(entry.title || "")) ? "platform" : "ctrl"));
          /* 选中高亮原地改：菜单里选的值若已平铺在行里，只挪
             高亮；没平铺（在更多里）才局部重绘把选中项补显。 */
          var idx = controls.indexOf(entry);
          var shownChip = null;
          if (discoverHost && idx >= 0) {
            discoverHost.querySelectorAll('[data-ctrl="' + idx + '"]').forEach(function (x) {
              var on = x.getAttribute("data-val") === nextValue;
              x.classList.toggle("on", on);
              if (on) shownChip = x;
            });
          }
          if (entry.action) void runControl(entry, Object.assign({}, discoverUi.infoMap));
          else if (!shownChip) paintDiscover();
          else if (discoverUi.books.stale) paintDiscBooks();
        }
        wrap.querySelectorAll("[data-more]").forEach(function (b) {
          b.addEventListener("click", function () {
            var entry = controls[Number(b.getAttribute("data-more"))];
            if (!entry) return;
            var chars = Array.isArray(entry.chars) ? entry.chars.map(String) : [];
            var value = discoverUi.infoMap[entry.title] != null ? discoverUi.infoMap[entry.title]
              : (entry.default != null ? entry.default : (chars[0] || ""));
            var kind = /源站|平台|来源/.test(String(entry.title || "")) ? "platform" : "ctrl";
            openDiscPop(b, kind, {
              items: chars.map(function (c) {
                return { label: c, on: c === value, leaf: true, onPick: function (api) {
                  api.close();
                  if (c !== value) applyControlValue(entry, c);
                } };
              }),
            });
          });
        });
        var moreSrcBtn = wrap.querySelector("[data-more-src]");
        if (moreSrcBtn) moreSrcBtn.addEventListener("click", function () {
          openDiscPop(moreSrcBtn, "source", {
            items: list.map(function (src) {
              return { label: sourceDisplayName(src), on: active.id === src.id, leaf: true,
                onPick: function (api) { api.close(); switchSource(src.id); } };
            }),
          });
        });
        var moreTagsBtn = wrap.querySelector("[data-more-tags]");
        if (moreTagsBtn) moreTagsBtn.addEventListener("click", function () {
          var groups = [];
          tagItems.forEach(function (t) {
            var last = groups[groups.length - 1];
            if (!last || last.title !== t.group) { last = { title: t.group, items: [] }; groups.push(last); }
            last.items.push(t);
          });
          function tagItem(t) {
            var on = discoverUi.selTag && discoverUi.selTag.sourceId === active.id &&
              discoverUi.selTag.url === t.entry.url;
            return { label: t.entry.title, on: !!on, leaf: true, onPick: function (api) {
              api.close();
              pickDiscTag(t.entry, t.group, active.id);
            } };
          }
          var named = groups.filter(function (g) { return g.title; });
          if (!named.length) {
            openDiscPop(moreTagsBtn, "tags", { items: tagItems.map(tagItem) });
            return;
          }
          openDiscPop(moreTagsBtn, "tags", {
            items: groups.map(function (g) {
              return { label: g.title || "其他", chev: true, onPick: function (api) {
                api.pushLevel({ head: g.title || "其他", items: g.items.map(tagItem) });
              } };
            }),
          });
        });
        wrap.querySelectorAll(".disc-tags-row [data-link]").forEach(function (b) {
          b.addEventListener("click", function () {
            pickDiscTag({ title: b.getAttribute("data-title"), url: b.getAttribute("data-link") },
              b.getAttribute("data-group") || "", active.id);
          });
        });
        discoverHost = wrap;
        /* 冷启动恢复到上次标签但书单缓存缺失（或首次升级还没
           存过）：进发现页后懒加载这一个标签一次，画在标签行
           下；有缓存时 restoreDiscBooksFromCache 已画好，这里
           不发请求。失败后靠重试按钮，不自动重试成环。 */
        if (discoverUi.selTag && discoverUi.selTag.sourceId === active.id &&
            entries.length && !discoverUi.loading && !discoverUi.busyAction) {
          restoreDiscBooksFromCache();
          var bk = discoverUi.books;
          if (!bk.loading && !bk.error && bk.displayKey !== discTagKey(discoverUi.selTag) &&
              bk.autoKey !== discTagKey(discoverUi.selTag)) {
            bk.autoKey = discTagKey(discoverUi.selTag);
            window.setTimeout(function () {
              if (discoverUi.selTag && discoverUi.books.displayKey !== discTagKey(discoverUi.selTag) &&
                  !discoverUi.books.loading && !discoverUi.books.error) {
                void loadDiscBooks(false);
              }
            }, 60);
          }
        }
        return wrap;
      }

      /* ================= 我的 ================= */
      /* 我的页（2026-12-12 参考截图，v1.36 加数据备份行）：顶部可修改头像+
         用户名、阅读概览、书源管理与数据备份各一栏，页尾一行软件版本号
         （APP_BUILD_LABEL）。设置等其他栏目不留
         ——正文字体/字重/翻页方式在阅读器设置面板里，书源导入
         入口在书源管理页右上角。 */
      var mineUi = mineUi || { mode: ["file", "paste", "url"].indexOf(uiSession.mineMode) >= 0 ? uiSession.mineMode : "file", error: "", importOpen: !!uiSession.mineImportOpen };
      function formatReadDuration(sec) {
        sec = Math.max(0, Math.floor(sec || 0));
        if (sec < 3600) return (sec > 0 && sec < 60 ? 1 : Math.floor(sec / 60)) + " 分钟";
        return (sec / 3600).toFixed(1) + " 小时";
      }
      /* ================= 数据备份（v1.36 Zheng） =================
         导出书架/进度/书源（含登录状态）/设置/资料/阅读时长为
         JSON 文件，换机导入恢复。不含正文/目录/发现等可再生
         缓存大块，也不含设备 ID（书源按设备限数，换机应生成
         新设备）与自定义字体/背景图文件（在 IndexedDB，备份
         里只有名字，换机后重新导入文件即可）。 */
      function buildBackupPayload() {
        save(); /* 先落盘，进度/设置都是最新 */
        var sources = app.state.sources;
        /* 阅读中内存里的书源可能被剥了 jsLib（省内存），导出
           必须拿 localStorage 里完整的那份，否则备份恢复后
           书源是坏的。 */
        try {
          var raw = window.localStorage.getItem(SOURCES_STORAGE_KEY);
          var parsed = raw ? JSON.parse(raw) : null;
          if (Array.isArray(parsed) && parsed.length) sources = parsed;
        } catch (e) { /* 单独键读不到就用内存份 */ }
        return {
          app: "X说",
          type: "xia-shuo-backup",
          version: 1,
          exportedAt: new Date().toISOString(),
          data: {
            state: {
              sources: sources,
              states: app.state.states,
              shelf: app.state.shelf,
              progress: app.state.progress,
              settings: app.state.settings,
            },
            profile: loadProfile(),
            reading: loadReadingDays(),
          },
        };
      }
      function exportBackup() {
        var payload = buildBackupPayload();
        var text = JSON.stringify(payload);
        var d = new Date();
        var pad = function (n) { return (n < 10 ? "0" : "") + n; };
        var name = "X说备份-" + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) +
          "-" + pad(d.getHours()) + pad(d.getMinutes()) + ".json";
        var blob = new Blob([text], { type: "application/json" });
        var download = function () {
          var url = URL.createObjectURL(blob);
          var a = document.createElement("a");
          a.href = url;
          a.download = name;
          document.body.appendChild(a);
          a.click();
          window.setTimeout(function () {
            if (a.parentNode) a.parentNode.removeChild(a);
            URL.revokeObjectURL(url);
          }, 4000);
          notify("备份文件已导出，保存好这个文件，换机时在「我的 → 数据备份」导入");
        };
        /* iOS（WKWebView 壳里 download 基本无效）走系统分享面板
           存到「文件」/微信；其它环境直接下载。 */
        var isIos = false;
        try { isIos = getDevice().ios; } catch (e) { /* 忽略 */ }
        if (isIos && navigator.share && typeof File !== "undefined") {
          var file = new File([blob], name, { type: "application/json" });
          if (!navigator.canShare || navigator.canShare({ files: [file] })) {
            navigator.share({ files: [file], title: name }).then(function () {
              notify("备份已分享保存");
            }, function (err) {
              if (err && err.name === "AbortError") return;
              download();
            });
            return;
          }
        }
        download();
      }
      function applyBackupPayload(payload) {
        var data = payload && payload.data;
        var state = data && data.state;
        if (!payload || payload.type !== "xia-shuo-backup" || !state ||
            !Array.isArray(state.shelf) || !Array.isArray(state.sources)) return false;
        try {
          var main = {
            sources: [],
            states: state.states && typeof state.states === "object" ? state.states : {},
            shelf: state.shelf,
            progress: state.progress && typeof state.progress === "object" ? state.progress : {},
            history: [],
            settings: state.settings && typeof state.settings === "object" ? state.settings : {},
          };
          window.localStorage.setItem(SOURCES_STORAGE_KEY, JSON.stringify(state.sources));
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(main));
          if (data.profile && typeof data.profile === "object") {
            window.localStorage.setItem(PROFILE_KEY, JSON.stringify(data.profile));
          }
          if (data.reading && typeof data.reading === "object") {
            window.localStorage.setItem(READING_KEY, JSON.stringify(data.reading));
          }
          ["novelreader.readerText", "novelreader.prevText", "novelreader.nextText",
           "novelreader.readerChapters"].forEach(function (k) {
            try { window.localStorage.removeItem(k); } catch (e) { /* 忽略 */ }
          });
          try {
            window.sessionStorage.removeItem("novelreader.route");
            window.sessionStorage.removeItem("novelreader.ui");
          } catch (e) { /* 忽略 */ }
        } catch (e) {
          notify("导入失败：本机存储空间不足，清理后再试", true);
          return false;
        }
        if (typeof pendingSaveTimer !== "undefined" && pendingSaveTimer) {
          window.clearTimeout(pendingSaveTimer);
          pendingSaveTimer = 0;
        }
        if (typeof readingDirty !== "undefined") readingDirty = false;
        return true;
      }
      function importBackupFile(file) {
        if (file.size > 20 * 1024 * 1024) {
          notify("这个文件太大了，不像 X说 备份文件", true);
          return;
        }
        var reader = new FileReader();
        reader.onload = function () {
          var payload = null;
          try { payload = JSON.parse(String(reader.result || "")); } catch (e) { payload = null; }
          var data = payload && payload.data;
          var state = data && data.state;
          if (!payload || payload.type !== "xia-shuo-backup" || !state ||
              !Array.isArray(state.shelf) || !Array.isArray(state.sources)) {
            notify("这不是 X说 的备份文件，导入已取消", true);
            return;
          }
          var when = payload.exportedAt
            ? new Date(payload.exportedAt).toLocaleString() : "未知时间";
          openConfirm({
            title: "导入备份并覆盖当前数据？",
            body: "备份导出于 " + when + "，含书架 " + state.shelf.length +
              " 本、书源 " + state.sources.length +
              " 个。导入后当前书架/进度/书源/设置会被覆盖，页面会刷新。",
            confirmLabel: "覆盖导入", danger: true,
            onConfirm: function () {
              if (!applyBackupPayload(payload)) return;
              notify("备份已导入，正在刷新…");
              window.setTimeout(function () { window.location.reload(); }, 500);
            },
          });
        };
        reader.onerror = function () { notify("备份文件读取失败，再试一次"); };
        reader.readAsText(file);
      }
      function openBackupSheet() {
        var ui = openAlertCard(
          '<p class="alert-title">数据备份</p>' +
          '<p class="alert-body">导出书架、阅读进度、书源（含登录状态）和设置到一个 JSON 文件，换机时导入恢复。' +
          "备份含书源登录状态，请妥善保管，不要发给别人。" +
          "正文/目录缓存与自定义字体、背景图文件不在备份内。</p>" +
          '<div class="backup-actions">' +
          '<button type="button" data-act="export" class="primary">导出备份</button>' +
          '<button type="button" data-act="import">导入备份</button>' +
          '<button type="button" data-act="cancel">取消</button></div>');
        ui.card.querySelector('[data-act="cancel"]').addEventListener("click", ui.close);
        ui.card.querySelector('[data-act="export"]').addEventListener("click", function () {
          ui.close();
          exportBackup();
        });
        ui.card.querySelector('[data-act="import"]').addEventListener("click", function () {
          ui.close();
          pickFile(".json,application/json", importBackupFile);
        });
      }

      /* ================= 数据同步（v1.38 Zheng） =================
         网页与手机共用同一同步码，经 VPS /sync 接口互传与
         数据备份相同格式的 JSON（书架/进度/书源含登录/设置）。
         同步码即钥匙：随机生成、只存本机，服务器只存其哈希
         命名的文件。上传带 baseUpdatedAt，云端已被别的设备
         更新时返回冲突，由用户选覆盖云端还是下载云端。 */
      var SYNC_KEY = "novelreader.sync.v1";
      function loadSyncCfg() {
        try {
          var o = JSON.parse(window.localStorage.getItem(SYNC_KEY) || "null");
          if (o && typeof o === "object") return o;
        } catch (e) { /* 损坏当未配置 */ }
        return { code: "", auto: false, baseUpdatedAt: 0, lastSyncAt: 0, fingerprint: "" };
      }
      function saveSyncCfg(cfg) {
        try { window.localStorage.setItem(SYNC_KEY, JSON.stringify(cfg)); } catch (e) { /* 忽略 */ }
      }
      function normalizeSyncCode(code) {
        return String(code || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
      }
      function formatSyncCode(code) {
        return normalizeSyncCode(code).replace(/(.{4})(?=.)/g, "$1-");
      }
      function generateSyncCode() {
        var alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
        var bytes = new Uint8Array(20);
        if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
        else for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
        var out = "";
        for (var j = 0; j < bytes.length; j++) out += alphabet[bytes[j] % alphabet.length];
        return out;
      }
      function syncFingerprint() {
        var raw = "";
        try {
          raw = (window.localStorage.getItem(STORAGE_KEY) || "") +
            (window.localStorage.getItem(SOURCES_STORAGE_KEY) || "");
        } catch (e) { /* 忽略 */ }
        var h = 5381;
        for (var i = 0; i < raw.length; i++) h = ((h << 5) + h + raw.charCodeAt(i)) >>> 0;
        return raw.length + ":" + h.toString(36);
      }
      function syncFetch(method, cfg, body) {
        return fetch("/sync", {
          method: method,
          headers: { "X-Sync-Code": normalizeSyncCode(cfg.code),
                     "Content-Type": "application/json" },
          body: body ? JSON.stringify(body) : undefined,
          cache: "no-store",
        }).then(function (resp) {
          return resp.json().catch(function () { return {}; }).then(function (data) {
            return { status: resp.status, data: data };
          });
        });
      }
      function syncUpload(force, quiet) {
        var cfg = loadSyncCfg();
        if (!normalizeSyncCode(cfg.code)) { notify("先生成或输入同步码", true); return Promise.resolve(false); }
        var payload = buildBackupPayload();
        return syncFetch("PUT", cfg, { baseUpdatedAt: cfg.baseUpdatedAt || 0,
          force: !!force, payload: payload }).then(function (r) {
          if (r.status === 200) {
            cfg.baseUpdatedAt = r.data.updatedAt;
            cfg.lastSyncAt = Date.now();
            cfg.fingerprint = syncFingerprint();
            saveSyncCfg(cfg);
            if (!quiet) notify("已上传到云端，另一台设备用同一同步码下载即可");
            return true;
          }
          if (r.status === 409) {
            if (!quiet) openConfirm({
              title: "云端有更新的数据",
              body: "另一台设备在 " + new Date(r.data.updatedAt).toLocaleString() +
                " 上传过。继续上传会覆盖云端那份；想保留云端的就取消，改点「从云端下载」。",
              confirmLabel: "覆盖云端", danger: true,
              onConfirm: function () { syncUpload(true, quiet); },
            });
            return false;
          }
          notify(r.status === 401 ? "同步码不对或太短，检查后重试" :
            r.status === 429 ? "尝试太频繁，10分钟后再试" :
            "上传失败（服务器 " + r.status + "），稍后再试", true);
          return false;
        }).catch(function () {
          if (!quiet) notify("连不上同步服务器（网络或当前页面跨域限制），可点新窗口打开 X说再同步", true);
          return false;
        });
      }
      function syncDownload(auto) {
        var cfg = loadSyncCfg();
        if (!normalizeSyncCode(cfg.code)) { notify("先生成或输入同步码", true); return Promise.resolve(false); }
        return syncFetch("GET", cfg).then(function (r) {
          if (r.status === 404) {
            if (!auto) notify("云端还没有数据，先在另一台设备上传", true);
            return false;
          }
          if (r.status !== 200 || !r.data.payload) {
            if (!auto) notify(r.status === 401 ? "同步码不对或太短，检查后重试" :
              r.status === 429 ? "尝试太频繁，10分钟后再试" :
              "下载失败（服务器 " + r.status + "），稍后再试", true);
            return false;
          }
          var payload = r.data.payload;
          var state = payload.data && payload.data.state;
          var apply = function () {
            cfg.baseUpdatedAt = r.data.updatedAt;
            cfg.lastSyncAt = Date.now();
            saveSyncCfg(cfg);
            if (!applyBackupPayload(payload)) return;
            cfg.fingerprint = syncFingerprint();
            saveSyncCfg(cfg);
            notify("已从云端同步，正在刷新…");
            window.setTimeout(function () { window.location.reload(); }, 500);
          };
          if (auto) { apply(); return true; }
          openConfirm({
            title: "从云端下载并覆盖本机？",
            body: "云端数据更新于 " + new Date(r.data.updatedAt).toLocaleString() +
              "，含书架 " + (state && state.shelf ? state.shelf.length : 0) +
              " 本、书源 " + (state && state.sources ? state.sources.length : 0) +
              " 个。下载后本机书架/进度/书源/设置会被覆盖，页面会刷新。",
            confirmLabel: "覆盖下载", danger: true, onConfirm: apply,
          });
          return true;
        }).catch(function () {
          if (!auto) notify("连不上同步服务器（网络或当前页面跨域限制），可点新窗口打开 X说再同步", true);
          return false;
        });
      }
      var syncAutoStarted = false;
      function startAutoSync() {
        if (syncAutoStarted) return;
        syncAutoStarted = true;
        var cfg = loadSyncCfg();
        if (!cfg.auto || !normalizeSyncCode(cfg.code)) return;
        syncFetch("GET", cfg).then(function (r) {
          if (r.status !== 200) return;
          var cur = loadSyncCfg();
          if (r.data.updatedAt > (cur.baseUpdatedAt || 0)) {
            if (syncFingerprint() === cur.fingerprint) syncDownload(true);
            else if (cur.notifiedUpdatedAt !== r.data.updatedAt) {
              cur.notifiedUpdatedAt = r.data.updatedAt;
              saveSyncCfg(cur);
            }
          }
        }).catch(function () { /* 自动同步失败不打扰 */ });
        var lastFp = syncFingerprint();
        var timer = 0;
        window.setInterval(function () {
          var cur = loadSyncCfg();
          if (!cur.auto || !normalizeSyncCode(cur.code)) return;
          var fp = syncFingerprint();
          if (fp === lastFp) return;
          lastFp = fp;
          if (timer) window.clearTimeout(timer);
          timer = window.setTimeout(function () { syncUpload(false, true); }, 5000);
        }, 20000);
      }
      function openSyncSheet() {
        var cfg = loadSyncCfg();
        var code = normalizeSyncCode(cfg.code);
        var last = cfg.lastSyncAt ? new Date(cfg.lastSyncAt).toLocaleString() : "还没同步过";
        var ui = openAlertCard(
          '<p class="alert-title">数据同步</p>' +
          '<p class="alert-body">手机和网页用同一个同步码，就能互传书架、阅读进度、书源和设置。' +
          "同步码就是钥匙，别发给别人。" +
          (code ? "<br>当前同步码：<b>" + esc(formatSyncCode(code)) + "</b><br>上次同步：" + esc(last) +
                  "<br>换同步码等于换一份云端数据，旧码的云端数据还在、用旧码能找回。"
                : "<br>还没设置同步码：自己设一个能记住的，或生成随机码，再到另一台输入同一个。") +
          "</p>" +
          '<div class="backup-actions">' +
          (code ? '<button type="button" data-act="upload" class="primary">上传到云端</button>' +
                  '<button type="button" data-act="download">从云端下载</button>'
                : '<button type="button" data-act="input" class="primary">自己设置同步码</button>') +
          (code ? '<button type="button" data-act="input">更换同步码</button>'
                : '<button type="button" data-act="gen">生成随机同步码</button>') +
          '<button type="button" data-act="auto">' + (cfg.auto ? "自动同步：开（点此关闭）" : "自动同步：关（点此开启）") + "</button>" +
          '<button type="button" data-act="cancel">取消</button></div>');
        function bind(act, fn) {
          var b = ui.card.querySelector('[data-act="' + act + '"]');
          if (b) b.addEventListener("click", function () { ui.close(); fn(); });
        }
        bind("cancel", function () {});
        bind("upload", function () { syncUpload(false, false); });
        bind("download", function () { syncDownload(false); });
        bind("gen", function () {
          var c = loadSyncCfg();
          c.code = generateSyncCode();
          c.baseUpdatedAt = 0;
          saveSyncCfg(c);
          openConfirm({
            title: "同步码已生成",
            body: formatSyncCode(c.code) + "。记下它，在另一台设备「我的 → 数据同步 → 输入同步码」填同一个。现在把本机数据上传到云端吗？",
            confirmLabel: "上传本机数据",
            onConfirm: function () { syncUpload(true, false); },
          });
        });
        bind("input", function () {
          openTextPrompt({
            title: "设置同步码",
            body: "自己设一个能记住的，另一台设备填同一个即可。至少 8 位，建议字母+数字组合（如生日加拼音）；同步码就是钥匙，太简单容易被别人猜到撞开，别用纯数字或常见词。只认字母和数字，不分大小写，横线可带可不带。",
            placeholder: "如 zheng2026book",
            maxLength: 40, confirmLabel: "保存",
            onSubmit: function (v) {
              var norm = normalizeSyncCode(v);
              if (norm.length < 8) { notify("同步码至少 8 位字母或数字", true); return; }
              var save = function () {
                var c = loadSyncCfg();
                c.code = norm;
                c.baseUpdatedAt = 0;
                saveSyncCfg(c);
                openConfirm({
                  title: "同步码已保存",
                  body: "现在把本机数据上传到云端吗？另一台设备填同一个同步码后点「从云端下载」即可。若云端已有这个码的数据，想拉下来就取消，改点「从云端下载」。",
                  confirmLabel: "上传本机数据",
                  onConfirm: function () { syncUpload(false, false); },
                });
              };
              var weak = norm.length < 10 || !/[A-Z]/.test(norm) || !/[0-9]/.test(norm);
              if (weak) {
                openConfirm({
                  title: "这个同步码偏简单",
                  body: "建议至少 8 位字母+数字组合，太简单容易被猜到。确定就用这个吗？",
                  confirmLabel: "就用这个", danger: true, onConfirm: save,
                });
              } else save();
            },
          });
        });
        bind("auto", function () {
          var c = loadSyncCfg();
          if (!normalizeSyncCode(c.code)) { notify("先生成或输入同步码", true); return; }
          c.auto = !c.auto;
          saveSyncCfg(c);
          notify(c.auto ? "自动同步已开启：打开时拉取、改动后自动上传" : "自动同步已关闭");
          if (c.auto) { syncAutoStarted = false; startAutoSync(); }
        });
      }

      function renderMine() {
        var st = app.state;
        var prof = loadProfile();
        var stats = readingStats();
        var displayName = prof.name || "X说读者";
        var readingCount = 0, finishedCount = 0;
        st.shelf.forEach(function (b) {
          var pr = st.progress[b.key];
          if (!pr) return;
          if (pr.totalChapters && pr.chapterIndex + 1 >= pr.totalChapters) finishedCount++;
          else readingCount++;
        });
        var todayMin = stats.todaySec > 0 && stats.todaySec < 60 ? 1 : Math.floor(stats.todaySec / 60);
        var wrap = el('<div class="page mine-page" style="padding-bottom:24px"></div>');
        function avatarInner() {
          var p = loadProfile();
          var nm = p.name || "X说读者";
          return (p.avatar
            ? '<img class="mine-avatar" src="' + esc(p.avatar) + '" alt="">'
            : '<span class="mine-avatar-fallback" aria-hidden="true">' + esc(nm.charAt(0)) + "</span>") +
            '<span class="mine-avatar-badge" aria-hidden="true">' + icon("camera", 15, 2.2) + "</span>";
        }
        wrap.innerHTML =
          '<div class="mine-profile">' +
            '<button type="button" class="mine-avatar-btn" data-act="avatar" aria-label="更换头像">' + avatarInner() + "</button>" +
            '<button type="button" class="mine-name-btn" data-act="name" aria-label="修改用户名">' + esc(displayName) + "</button>" +
            '<p class="mine-name-hint">点头像换图 · 点名字改名</p>' +
          "</div>" +
          '<section class="read-overview" aria-label="阅读概览">' +
            '<div class="read-ov-head"><div><h2 class="read-ov-title">阅读概览</h2>' +
            '<p class="read-ov-sub">阅读时长 · 本机统计</p></div>' +
            '<div class="read-ov-total"><span class="num">' + esc(formatReadDuration(stats.totalSec)) + '</span>' +
            '<span class="lbl">累计阅读</span></div></div>' +
            '<div class="read-ov-grid">' +
              '<div class="read-ov-cell"><span class="ic">' + icon("clock", 19, 2.2) + '</span>' +
              '<span class="num">' + esc(formatReadDuration(stats.monthSec)) + '</span><span class="lbl">本月时长</span></div>' +
              '<div class="read-ov-cell"><span class="ic">' + icon("bookOpen", 19, 2.2) + '</span>' +
              '<span class="num">' + readingCount + '</span><span class="lbl">在读</span></div>' +
              '<div class="read-ov-cell"><span class="ic">' + icon("circleCheck", 19, 2.2) + '</span>' +
              '<span class="num">' + finishedCount + '</span><span class="lbl">已读完</span></div>' +
            "</div>" +
            '<p class="read-ov-streak">' + icon("flame", 17, 2.2) +
            "<span>连续阅读 <b>" + stats.streak + " 天</b> · 今日阅读 <b>" + todayMin + " 分钟</b></span></p>" +
          "</section>" +
          '<button type="button" class="mine-entry" data-act="sources">' +
            '<span class="mine-entry-icon">' + icon("bookOpen", 21, 2) + "</span>" +
            '<span class="mine-entry-label">书源管理</span>' +
            '<span class="mine-entry-count">' + (st.sources.length ? st.sources.length + " 个书源" : "未导入") + "</span>" +
            icon("chevronRight", 18, 2.2) +
          "</button>" +
          '<button type="button" class="mine-entry" data-act="sync">' +
            '<span class="mine-entry-icon" style="background:linear-gradient(145deg,#30d158,#0a7d33)">' + icon("refresh", 21, 2) + "</span>" +
            '<span class="mine-entry-label">数据同步</span>' +
            '<span class="mine-entry-count">' + (normalizeSyncCode(loadSyncCfg().code) ? "已设置同步码" : "手机 / 网页互通") + "</span>" +
            icon("chevronRight", 18, 2.2) +
          "</button>" +
          '<button type="button" class="mine-entry" data-act="backup">' +
            '<span class="mine-entry-icon" style="background:linear-gradient(145deg,#0a84ff,#0055d4)">' + icon("download", 21, 2) + "</span>" +
            '<span class="mine-entry-label">数据备份</span>' +
            '<span class="mine-entry-count">导出 / 导入</span>' +
            icon("chevronRight", 18, 2.2) +
          "</button>" +
          '<p class="version-line">' + esc(APP_BUILD_LABEL) + "</p>";
        var avatarBtn = wrap.querySelector('[data-act="avatar"]');
        avatarBtn.addEventListener("click", function () {
          pickAvatarImage(function (dataUrl) {
            if (saveProfile({ avatar: dataUrl })) {
              avatarBtn.innerHTML = avatarInner();
              notify("头像已更新");
            } else {
              notify("头像没保存上，本机存储空间不足，清理后再试");
            }
          });
        });
        var nameBtn = wrap.querySelector('[data-act="name"]');
        nameBtn.addEventListener("click", function () {
          openTextPrompt({
            title: "修改用户名",
            body: "留空则显示「X说读者」。",
            value: loadProfile().name,
            placeholder: "X说读者",
            maxLength: 24,
            onSubmit: function (v) {
              if (saveProfile({ name: v })) {
                nameBtn.textContent = v || "X说读者";
                avatarBtn.innerHTML = avatarInner();
                notify("用户名已更新");
              } else {
                notify("用户名没保存上，本机存储空间不足");
              }
            },
          });
        });
        wrap.querySelector('[data-act="sources"]').addEventListener("click", function () {
          navigate({ name: "sources" });
        });
        wrap.querySelector('[data-act="backup"]').addEventListener("click", openBackupSheet);
        wrap.querySelector('[data-act="sync"]').addEventListener("click", openSyncSheet);
        return wrap;
      }

      /* ================= 书源管理 ================= */
      function sourceVersionLabel(stored) {
        var s = stored.source || {};
        var m = String(s.bookSourceName || "").match(/v?\d+(?:\.\d+){1,3}/i);
        if (m) return m[0].charAt(0).toLowerCase() === "v" ? m[0] : "v" + m[0];
        try {
          var host = new URL(s.bookSourceUrl || "").hostname;
          if (host) return host;
        } catch (e) { /* 地址不是完整 URL 就落到类型 */ }
        return s.bookSourceType === 1 ? "听书" : s.bookSourceType === 2 ? "漫画" : "小说";
      }
      function sourceAvatarHtml(stored) {
        if (stored.avatar && stored.avatar.indexOf("data:image/") === 0) {
          return '<img class="src-avatar" src="' + esc(stored.avatar) + '" alt="">';
        }
        var clean = sourceDisplayName(stored).replace(/^[^一-鿿A-Za-z0-9]+/, "");
        return '<span class="src-avatar-fallback" aria-hidden="true">' + esc(clean.charAt(0) || "书") + "</span>";
      }
      function sourceSubLabel(stored) {
        var s = stored.source || {};
        var loggedIn = Boolean(sourceStateOf(stored.id).loginHeader);
        var parts = [sourceVersionLabel(stored)];
        if (s.loginUi) parts.push(loggedIn ? "已登录" : "可登录");
        if (s.enabledExplore !== false && s.exploreUrl) parts.push("有发现页");
        return parts.join(" · ");
      }
      /* 编辑书源 JSON：大文本编辑，保存前校验（能解析、像书源、
         有名称），校验不过不落盘并在弹层里报中文原因；保存前
         把旧版备份到单独键。书源 id 不随改名/改地址变化，书架、
         进度、登录状态继续对得上。 */
      function openSourceEditor(stored, onSaved) {
        if (window.__sourcesStripped) {
          notify("书源正在阅读中使用，退出阅读器后再编辑");
          return;
        }
        closeOverlay();
        var wrap = el('<div class="sheet-mask" role="dialog" aria-modal="true"></div>');
        var sheet = el('<div class="sheet animate-sheet-up"></div>');
        sheet.innerHTML =
          '<div class="sheet-grab" aria-hidden="true"></div>' +
          '<div class="sheet-head"><h2>编辑书源</h2>' +
          '<button type="button" class="sheet-close" aria-label="关闭编辑">' + icon("x", 19) + "</button></div>" +
          '<p style="margin:0 0 10px;font-size:12.5px;line-height:19px;color:var(--dim)">' +
          esc(sourceDisplayName(stored)) + " · 保存后书源标识不变，书架和登录状态继续可用；改坏了校验会拦下，不会存坏。</p>" +
          '<textarea class="src-edit-area" aria-label="书源 JSON" spellcheck="false"></textarea>' +
          '<p role="alert" class="err-text" data-role="edit-error" style="display:none;margin:8px 0 0"></p>' +
          '<div style="display:flex;gap:10px;margin-top:14px">' +
          '<button type="button" class="btn-fill" data-act="cancel" style="flex:1">取消</button>' +
          '<button type="button" class="btn-accent" data-act="save" style="flex:1;border-radius:999px">保存</button></div>';
        wrap.appendChild(sheet);
        overlayRoot.appendChild(wrap);
        var area = sheet.querySelector(".src-edit-area");
        area.value = JSON.stringify(stored.source, null, 2);
        var errNode = sheet.querySelector('[data-role="edit-error"]');
        function fail(msg) {
          errNode.textContent = msg;
          errNode.style.display = "";
        }
        sheet.querySelector(".sheet-close").addEventListener("click", closeOverlay);
        sheet.querySelector('[data-act="cancel"]').addEventListener("click", closeOverlay);
        wrap.addEventListener("click", function (e) { if (e.target === wrap) closeOverlay(); });
        sheet.querySelector('[data-act="save"]').addEventListener("click", function () {
          var parsed;
          try { parsed = JSON.parse(area.value); }
          catch (e) { fail("内容不是有效的 JSON，没有保存。检查逗号、引号和括号是否配对。"); return; }
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            fail("书源应该是一个 JSON 对象（以 { 开头），没有保存。");
            return;
          }
          if (!normalizeSources([parsed]).length ||
              !String(parsed.bookSourceName || "").trim()) {
            fail("没找到书源必需的字段（bookSourceName / ruleSearch 等），没有保存。");
            return;
          }
          try {
            window.localStorage.setItem("novelreader.sourceBackup." + stored.id,
              JSON.stringify(stored.source));
          } catch (e) { /* 备份写不下不拦保存 */ }
          stored.source = parsed;
          sourcesPersistDirty = true;
          save();
          closeOverlay();
          notify("书源已保存");
          if (onSaved) onSaved();
        });
      }
      function renderSourceManage() {
        var st = app.state;
        var wrap = el('<div class="page-shell"></div>');
        var head = el(
          '<header class="src-manage-head">' +
          '<button type="button" class="back-circle" aria-label="返回我的">' + icon("chevronLeft", 24, 2.2) + "</button>" +
          '<h1 class="src-manage-title">书源管理</h1>' +
          '<button type="button" class="src-import-btn" aria-expanded="false">' + icon("plus", 16, 2.4) + "导入</button>" +
          "</header>");
        head.querySelector(".back-circle").addEventListener("click", function () { goBack({ name: "tabs" }); });
        wrap.appendChild(head);
        var bodyBox = el('<div class="page-scroll"></div>');
        wrap.appendChild(bodyBox);
        var countLine = el('<p class="src-count-line"></p>');
        bodyBox.appendChild(countLine);
        function paintCount() {
          countLine.textContent = "已导入 " + app.state.sources.length + " 个书源" +
            (app.state.sources.length ? " · 长按书源可置顶、配置、编辑" : "");
        }
        paintCount();
        if (!st.sources.length) {
          bodyBox.appendChild(el(
            '<div class="hint-card">' + icon("bookOpen", 22) +
            '<div style="min-width:0;font-size:12.5px;line-height:19px">' +
            '<p style="margin:0;font-size:14px;font-weight:600;color:var(--text)">先导入一个书源就能开始看书</p>' +
            '<p style="margin:2px 0 0;color:var(--dim)">X说不自带书源。把你自己的书源 JSON 文件选进来，或粘贴 JSON、贴链接导入；需要账号的书源，长按选「配置书源」登录。</p></div></div>'));
        }
        /* 导入区：右上角「导入」展开/收起；没有书源时默认展开。
           文件/粘贴/链接三种方式与旧版一致，导入更新已有书源时
           保留它的自定义名、头像和启用开关。 */
        var importBox = el('<div></div>');
        bodyBox.appendChild(importBox);
        var importBtn = head.querySelector(".src-import-btn");
        function paintImportVisibility() {
          var open = mineUi.importOpen || !app.state.sources.length;
          importBox.style.display = open ? "" : "none";
          importBtn.setAttribute("aria-expanded", String(open));
        }
        importBtn.addEventListener("click", function () {
          mineUi.importOpen = !(mineUi.importOpen || !app.state.sources.length);
          saveUiSession({ mineImportOpen: mineUi.importOpen });
          paintImportVisibility();
        });
        function doImportText(text) {
          mineUi.error = "";
          var parsed;
          try { parsed = JSON.parse(text); }
          catch (e) { mineUi.error = "内容不是有效的 JSON，导入失败。"; buildImport(); return; }
          var found = normalizeSources(parsed);
          if (!found.length) {
            mineUi.error = "没有在内容里找到书源（需要包含 bookSourceName / ruleSearch 等字段）。";
            buildImport();
            return;
          }
          var added = 0, updated = 0;
          found.forEach(function (source) {
            var id = sourceIdOf(source);
            var idx = -1;
            app.state.sources.forEach(function (x, i) { if (x.id === id) idx = i; });
            if (idx >= 0) {
              var old = app.state.sources[idx];
              app.state.sources[idx] = {
                id: id, enabled: old.enabled, source: source,
                customName: old.customName, avatar: old.avatar,
              };
              updated++;
            } else {
              app.state.sources.push({ id: id, enabled: source.enabled !== false, source: source });
              added++;
            }
          });
          sourcesPersistDirty = true;
          save();
          mineUi.importOpen = false;
          saveUiSession({ mineImportOpen: false });
          notify("导入完成：新增 " + added + " 个，更新 " + updated + " 个");
          show();
        }
        function buildImport() {
          importBox.innerHTML = "";
          var card = el('<div class="import-card"><div class="seg2" role="tablist" aria-label="导入方式">' +
            [["file", "文件", "fileUp"], ["paste", "粘贴", "clipboardPaste"], ["url", "链接", "link2"]].map(function (m) {
              return '<button type="button" role="tab" aria-selected="' + (mineUi.mode === m[0]) + '" data-mode="' + m[0] + '"' +
                (mineUi.mode === m[0] ? ' class="on"' : "") + ">" + icon(m[2], 17) + m[1] + "</button>";
            }).join("") + "</div>" +
            '<div data-role="import-body" style="padding-top:12px"></div>' +
            (mineUi.error ? '<p role="alert" class="err-text" style="padding-top:8px;margin:0">' + esc(mineUi.error) + "</p>" : "") +
            "</div>");
          importBox.appendChild(card);
          card.querySelectorAll("[data-mode]").forEach(function (b) {
            b.addEventListener("click", function () {
              mineUi.mode = b.getAttribute("data-mode");
              mineUi.error = "";
              saveUiSession({ mineMode: mineUi.mode });
              buildImport();
            });
          });
          var body = card.querySelector('[data-role="import-body"]');
          if (mineUi.mode === "file") {
            body.innerHTML = '<input type="file" accept=".json,application/json,text/plain" class="sr-only" aria-label="选择书源 JSON 文件"><button type="button" class="btn-fill" style="width:100%;border-radius:12px">选择书源 JSON 文件</button>';
            var fileInput = body.querySelector("input");
            body.querySelector("button").addEventListener("click", function () { fileInput.click(); });
            fileInput.addEventListener("change", function () {
              var f = fileInput.files && fileInput.files[0];
              if (f) f.text().then(doImportText);
              fileInput.value = "";
            });
          } else if (mineUi.mode === "paste") {
            body.innerHTML = '<label class="sr-only" for="paste-box">粘贴书源 JSON</label><textarea id="paste-box" class="field-input" rows="5" placeholder="把书源 JSON 粘贴到这里（单个对象或数组都可以）"></textarea><button type="button" class="btn-accent" style="width:100%;margin-top:8px;border-radius:12px" disabled>导入</button>';
            var ta = body.querySelector("textarea");
            var btn = body.querySelector("button");
            ta.addEventListener("input", function () { btn.disabled = !ta.value.trim(); });
            btn.addEventListener("click", function () { doImportText(ta.value); });
          } else {
            body.innerHTML = '<label class="sr-only" for="url-box">书源 JSON 链接</label><input id="url-box" class="field-input" type="url" inputmode="url" placeholder="https://…/source.json"><button type="button" class="btn-accent" style="width:100%;margin-top:8px;border-radius:12px" disabled>从链接导入</button>';
            var ui = body.querySelector("input");
            var ub = body.querySelector("button");
            ui.addEventListener("input", function () { ub.disabled = !ui.value.trim(); });
            ub.addEventListener("click", async function () {
              var u = ui.value.trim();
              if (!u) return;
              ub.disabled = true; ub.textContent = "正在下载…";
              try {
                var res = await fetch(u);
                if (!res.ok) throw new Error("HTTP " + res.status);
                doImportText(await res.text());
              } catch (e) {
                mineUi.error = "链接导入失败：" + (e instanceof Error ? e.message : String(e)) + "（对方站点可能不允许跨域读取，可以下载 JSON 后用文件导入）";
                buildImport();
              }
            });
          }
          paintImportVisibility();
        }
        buildImport();

        var listBox = el('<div class="src-list"></div>');
        bodyBox.appendChild(listBox);
        if (!st.sources.length) {
          listBox.innerHTML = '<div class="src-empty"><p style="margin:0;font-size:14px;font-weight:500">还没有书源</p>' +
            '<p style="margin:4px auto 0;max-width:16rem;font-size:12.5px;line-height:19px;color:var(--dim)">用上方的文件 / 粘贴 / 链接任选一种导入，导入的书源会保存在本机。</p></div>';
          return wrap;
        }
        st.sources.forEach(function (stored) {
          var card = el('<article class="source-card lp-target' + (stored.enabled ? "" : " off") + '"></article>');
          function paintCard() {
            card.className = "source-card lp-target" + (stored.enabled ? "" : " off");
            card.innerHTML = sourceAvatarHtml(stored) +
              '<div class="src-card-main"><h3 class="src-card-name">' + esc(sourceDisplayName(stored)) + "</h3>" +
              '<p class="src-card-sub">' + esc(sourceSubLabel(stored)) + "</p></div>" +
              '<button type="button" role="switch" aria-checked="' + stored.enabled + '" aria-label="' +
              (stored.enabled ? "停用" : "启用") + "书源 " + esc(sourceDisplayName(stored)) +
              '" class="switch' + (stored.enabled ? " on" : "") + '"><span class="knob"></span></button>';
            card.querySelector(".switch").addEventListener("click", function (e) {
              e.stopPropagation();
              stored.enabled = !stored.enabled;
              sourcesPersistDirty = true;
              save();
              paintCard();
            });
          }
          paintCard();
          /* 点按卡片进配置（登录页），长按弹六项菜单；开关点按
             只切换启用，不触发长按也不进配置。 */
          card.addEventListener("click", function () { openLoginSheet(stored.id); });
          attachLongPress(card, function (x, y) {
            openLpMenu(x, y, sourceDisplayName(stored), [
              { icon: "pin", label: "置顶", fn: function () {
                var idx = app.state.sources.indexOf(stored);
                if (idx <= 0) { notify("已经在最前面了"); return; }
                app.state.sources.splice(idx, 1);
                app.state.sources.unshift(stored);
                sourcesPersistDirty = true;
                save();
                if (listBox.firstChild && listBox.firstChild !== card) {
                  listBox.insertBefore(card, listBox.firstChild);
                }
                bodyBox.scrollTop = 0;
                notify("已置顶");
              } },
              { icon: "image", label: "更换头像", fn: function () {
                pickAvatarImage(function (dataUrl) {
                  stored.avatar = dataUrl;
                  sourcesPersistDirty = true;
                  save();
                  paintCard();
                  notify("书源头像已更新");
                });
              } },
              { icon: "gear", label: "配置书源", fn: function () { openLoginSheet(stored.id); } },
              { icon: "pencil", label: "重命名", fn: function () {
                var original = stored.source.bookSourceName || "";
                openTextPrompt({
                  title: "重命名书源",
                  body: "只改显示名，不影响书架和登录。留空恢复原名「" + original + "」。",
                  value: stored.customName || original,
                  placeholder: original,
                  maxLength: 60,
                  onSubmit: function (v) {
                    if (v && v !== original) stored.customName = v;
                    else delete stored.customName;
                    sourcesPersistDirty = true;
                    save();
                    paintCard();
                    notify("书源名称已更新");
                  },
                });
              } },
              { icon: "braces", label: "编辑书源", fn: function () {
                openSourceEditor(stored, paintCard);
              } },
              { icon: "trash", label: "删除", danger: true, fn: function () {
                openConfirm({
                  title: "删除书源「" + sourceDisplayName(stored) + "」？",
                  body: "删除后发现页不再显示这个书源，书架里来自它的书将无法打开，登录状态一并删除。",
                  confirmLabel: "删除", danger: true,
                  onConfirm: function () {
                    app.state.sources = app.state.sources.filter(function (x) { return x.id !== stored.id; });
                    delete app.state.states[stored.id];
                    sourcesPersistDirty = true;
                    save();
                    if (!app.state.sources.length) { show(); return; }
                    if (card.parentNode) card.parentNode.removeChild(card);
                    paintCount();
                    notify("书源已删除");
                  },
                });
              } },
            ]);
          });
          listBox.appendChild(card);
        });
        return wrap;
      }

      /* ================= 书单页（分类列表 / 搜索结果） ================= */
      function renderBookListPage(route) {
        var mode = route.name === "search" ? "search" : "list";
        var sourceId = route.sourceId;
        var sourceName = storedOf(sourceId) ? sourceDisplayName(storedOf(sourceId)) : undefined;
        var title = mode === "search" ? "搜索" : route.title;
        var wrap = el('<div class="page-shell book-list-page"></div>');
        var items = [];
        var page = 1;
        var kw = route.keyword || "";
        var done = false;
        var loadingMore = false;
        /* 增量渲染：195KB 搜索结果以前整份对象 + 整列表 DOM
           同时常驻、封面一起请求，渲染后闲置就被 iOS 重载。
           现在首屏只画 20 条，余下滚动到底/点按钮逐批追加
           （只追加新行、不重绘已有行），封面 lazy + 异步解码
           （bookRowHtml/coverHtml 既有）。items 简介统一截
           400 字（直取映射已截，Worker 路径在这里截）。 */
        var LIST_PAGE_SIZE = 20;
        var shownCount = LIST_PAGE_SIZE;
        var renderedCount = 0;
        var listEl = null;
        var footerEl = null;
        function slimBooks(books) {
          return (books || []).map(function (b) {
            if (b && typeof b.intro === "string" && b.intro.length > 400) {
              return Object.assign({}, b, { intro: b.intro.slice(0, 400) });
            }
            return b;
          });
        }
        /* 已加载的书单（包括翻页加载的）存一份：重载恢复或从详情
           返回时直接画出来，不从第一页重新跑引擎加载。简介已
           瘦身，payload 上限收到 400KB。 */
        var LIST_CACHE_KEY = "novelreader.listCache";
        var listCacheId = mode + "|" + sourceId + "|" + (mode === "search" ? (route.keyword || "") : (route.url || ""));
        function saveListCache() {
          try {
            /* 瘦身版可恢复缓存：简介截 100 字，948 条搜索结果
               也能存下（以前整份超 400KB 直接不存，恢复只能靠
               450KB 搜索种子常驻）。仍超限就按比例少存尾部，
               返回/重载至少画出前面结果、不整搜重来。 */
            var cacheItems = items.map(function (b) {
              if (b && typeof b.intro === "string" && b.intro.length > 100) {
                return Object.assign({}, b, { intro: b.intro.slice(0, 100) });
              }
              return b;
            });
            var payload = JSON.stringify({ id: listCacheId, items: cacheItems, page: page, done: done });
            while (payload.length >= 380000 && cacheItems.length > 20) {
              cacheItems = cacheItems.slice(0, Math.max(20, Math.floor(cacheItems.length * 380000 / payload.length)));
              payload = JSON.stringify({ id: listCacheId, items: cacheItems, page: page, done: false });
            }
            if (payload.length < 400000) sessionSet(LIST_CACHE_KEY, payload);
          } catch (e) { /* 缓存写失败不影响本次使用 */ }
        }

        var header = el('<header class="topbar glass-bar"><button type="button" class="back-btn" aria-label="返回">' + icon("chevronLeft", 24) + '</button><h1 class="bar-title">' + esc(title) + "</h1></header>");
        header.querySelector(".back-btn").addEventListener("click", function () { goBack(); });
        wrap.appendChild(header);

        if (mode === "search") {
          var form = el('<form class="search-row" style="padding:12px 16px 0"><label class="search-box">' + icon("search", 20) + '<span class="sr-only">搜索书名或作者</span><input type="text" placeholder="书名 / 作者，也可 书名@源站" value="' + esc(kw) + '"></label><button type="submit" class="search-btn">搜索</button></form>');
          var input = form.querySelector("input");
          input.addEventListener("input", function () { kw = input.value; if (app.route.name === "search") { app.route.keyword = kw; persistCurrentRoute(); } });
          /* 手动点搜索 = 明确要新结果：fresh 跳过种子/缓存真搜
             一次；页面恢复/返回走缓存与种子，零重请求。 */
          form.addEventListener("submit", function (e) { e.preventDefault(); void loadFirst(kw.trim(), true); });
          wrap.appendChild(form);
        }

        var bodyBox = el('<div class="page-scroll"></div>');
        wrap.appendChild(bodyBox);
        /* 内容无缝替换：骨架屏/旧书单留作覆盖层，新书单上屏后才撤，
           加载完成那一刻不露底色、不闪。 */
        var bodyWrap = null;
        function setBody(html) {
          var w = el('<div></div>');
          w.innerHTML = html;
          if (bodyWrap) seamlessReplace(bodyWrap, w, { waitFonts: true, waitImages: true, coverHeight: bodyBox.clientHeight });
          else bodyBox.appendChild(w);
          bodyWrap = w;
          listEl = null; footerEl = null; renderedCount = 0;
          return w;
        }

        function paintLoading() {
          /* 统一加载动画卡，不报请求步数/地址/已等秒数。 */
          var w = setBody(loadingCardHtml() +
            [0, 1, 2, 3].map(function () {
              return '<div class="skel-book"><div class="skel-cover animate-pulse"></div><div class="skel-lines"><div class="skel-line animate-pulse" style="width:66%"></div><div class="skel-line animate-pulse" style="width:33%"></div><div class="skel-line animate-pulse" style="width:50%"></div></div></div>';
            }).join(""));
          return w;
        }
        function bindRows(rows, offset) {
          rows.forEach(function (row, i) {
            row.addEventListener("click", function () {
              navigate({ name: "book", ref: itemToRef(sourceId, items[offset + i]) });
            });
          });
        }
        function footerHtml() {
          if (loadingMore) {
            return '<p class="progress-line" style="justify-content:center;padding:20px 16px">' + icon("refresh", 13) + "<span>正在加载更多</span></p>";
          }
          if (shownCount < items.length) {
            return '<button type="button" class="btn-fill" data-act="more" style="display:block;margin:20px auto">显示更多结果（剩余 ' + (items.length - shownCount) + "）</button>";
          }
          if (!done) {
            return '<button type="button" class="btn-fill" data-act="more" style="display:block;margin:20px auto">加载更多</button>';
          }
          return '<p style="padding:20px 0;text-align:center;font-size:13px;color:var(--dim)">已经到底了</p>';
        }
        function paintFooter() {
          if (!footerEl) return;
          footerEl.innerHTML = footerHtml();
          var spin = footerEl.querySelector(".progress-line svg");
          if (spin) spin.classList.add("animate-spin");
          var more = footerEl.querySelector('[data-act="more"]');
          if (more) more.addEventListener("click", function () { void loadMore(); });
        }
        /* 追加一批行到现有列表（不重绘已有行、不动滚动位置）：
           滚动到底或点「显示更多结果」时调用。 */
        function appendBatch() {
          if (!listEl || renderedCount >= Math.min(shownCount, items.length)) {
            paintFooter();
            return;
          }
          var from = renderedCount;
          var to = Math.min(shownCount, items.length);
          var holder = el('<div class="book-list-divided"></div>');
          holder.innerHTML = items.slice(from, to).map(function (item) {
            return bookRowHtml(item, sourceName);
          }).join("");
          var rows = Array.prototype.slice.call(holder.children);
          rows.forEach(function (row) { listEl.appendChild(row); });
          bindRows(rows, from);
          renderedCount = to;
          if (typeof queueDetailPrefetch === "function") {
            queueDetailPrefetch(sourceId, items.slice(from, to));
          }
          if (window.__diagBeacon) {
            window.__diagBeacon(mode + "-paint-" + renderedCount + "-" + items.length);
          }
          paintFooter();
        }
        function paintList() {
          if (!items.length) {
            setBody('<p style="padding:40px 16px;text-align:center;font-size:14px;color:var(--dim)">' +
              (mode === "search" ? "没有搜到结果，换个关键词试试。" : "这个分类暂时没有书籍。") + "</p>");
            return;
          }
          if (listEl && bodyWrap && bodyWrap.contains(listEl)) {
            /* 同一份列表续画（揭示下一批/加载更多状态）：只追加。 */
            appendBatch();
            return;
          }
          shownCount = Math.min(Math.max(shownCount, LIST_PAGE_SIZE), items.length);
          var first = items.slice(0, shownCount);
          var w = setBody('<div class="book-list-divided">' +
            first.map(function (item) { return bookRowHtml(item, sourceName); }).join("") +
            '</div><div data-role="list-footer"></div>');
          listEl = w.querySelector(".book-list-divided");
          footerEl = w.querySelector('[data-role="list-footer"]');
          renderedCount = first.length;
          bindRows(Array.prototype.slice.call(listEl.children), 0);
          if (typeof queueDetailPrefetch === "function") {
            queueDetailPrefetch(sourceId, first);
          }
          if (window.__diagBeacon) {
            window.__diagBeacon(mode + "-paint-first-" + renderedCount + "-" + items.length);
          }
          paintFooter();
          /* 首屏画出、瘦身列表缓存已落盘：搜索种子使命完成，
             延迟半秒释放（等首屏真正上屏），不长期抬基线。 */
          if (mode === "search" && typeof window.__releaseSearchSeed === "function") {
            window.setTimeout(function () { window.__releaseSearchSeed(); }, 500);
          }
          if (mode !== "search" && typeof window.__releaseListSeed === "function") {
            window.setTimeout(function () { window.__releaseListSeed(); }, 500);
          }
        }
        /* 滚动接近底部：先揭示已取回的下一批，全部揭示完且
           还有下一页才自动取下一页（取回也只揭示首批）。 */
        var scrollTicking = false;
        bodyBox.addEventListener("scroll", function () {
          if (scrollTicking) return;
          scrollTicking = true;
          requestAnimationFrame(function () {
            scrollTicking = false;
            if (!items.length || loadingMore) return;
            var remain = bodyBox.scrollHeight - bodyBox.scrollTop - bodyBox.clientHeight;
            if (remain > 700) return;
            if (shownCount < items.length) {
              shownCount = Math.min(items.length, shownCount + LIST_PAGE_SIZE);
              appendBatch();
            } else if (!done) {
              void loadMore();
            }
          });
        }, { passive: true });
        function paintError(msg) {
          var w = setBody('<div style="padding:48px 16px;text-align:center"><p style="margin:0 0 6px;font-size:16px;font-weight:600">加载失败</p><p class="err-text" style="margin:0">' + esc(msg) + '</p><button type="button" class="btn-fill" style="margin-top:12px;height:40px">重试</button><p style="margin:12px 0 0;font-size:13px;color:var(--dim)">也可以点左上角返回，切换到别的分类。</p></div>');
          w.querySelector("button").addEventListener("click", function () { void loadFirst(kw, true); });
        }
        /* 分类书单加载设 60 秒截止：某个分类的接口挂死或一直失败时，
           到点就结束并显示「加载失败」，不再无限转圈；任务一结束，
           引擎串行队列也随之放行，切换到别的分类能立刻加载。 */
        var LIST_LOAD_TIMEOUT_MS = 60000;
        async function fetchPage(p, searchKw, progCb, fresh) {
          var opts = { onProgress: progCb, timeoutMs: LIST_LOAD_TIMEOUT_MS, fresh: !!fresh };
          if (mode === "search") {
            var o1 = await run(sourceId, "search", { key: searchKw, page: p }, opts);
            return o1.value.books || [];
          }
          var o2 = await run(sourceId, "fetchList", { url: route.url || "", ruleSet: "ruleExplore", page: p }, opts);
          return o2.value.books || [];
        }
        var loadSeq = 0;
        async function loadFirst(searchKw, manual) {
          var seq = ++loadSeq;
          if (mode === "search") {
            listCacheId = mode + "|" + sourceId + "|" + (searchKw || "");
            if (app.route.name === "search") { app.route.keyword = searchKw || ""; persistCurrentRoute(); }
          }
          paintLoading();
          try {
            var books = await fetchPage(1, searchKw, null, manual);
            if (seq !== loadSeq) return;
            items = slimBooks(books);
            books = null;
            page = 1;
            done = !items.length;
            shownCount = LIST_PAGE_SIZE;
            saveListCache();
            paintList();
          } catch (e) {
            if (seq === loadSeq) {
              paintError(e instanceof Error ? e.message : String(e));
            }
          } finally {
            /* 加载动画卡随 paintList/paintError 整块替换消失。 */
          }
        }
        async function loadMore() {
          if (loadingMore) return;
          /* 先揭示已取回但还没画的批次，不发请求。 */
          if (shownCount < items.length) {
            shownCount = Math.min(items.length, shownCount + LIST_PAGE_SIZE);
            appendBatch();
            return;
          }
          if (done) return;
          loadingMore = true;
          paintFooter();
          try {
            var books = await fetchPage(page + 1, kw, function () {});
            if (!books.length) done = true;
            else {
              items = items.concat(slimBooks(books));
              page += 1;
              shownCount = Math.min(items.length, shownCount + LIST_PAGE_SIZE);
            }
            books = null;
          } catch (e) {
            notify(e instanceof Error ? e.message : String(e));
          } finally {
            loadingMore = false;
            saveListCache();
            paintList();
          }
        }
        var restoredList = false;
        if (route.restoreCache) {
          try {
            var lc = JSON.parse(sessionGet(LIST_CACHE_KEY) || "null");
            /* 旧版坏缓存（条目全缺 bookUrl/book_id，点开必报
               缺少书籍标识）不恢复，直接重新加载一份好的。 */
            var lcUsable = lc && Array.isArray(lc.items) && lc.items.some(function (b) {
              return b && (b.bookUrl || (b.book_id != null && b.book_id !== ""));
            });
            if (lc && lc.id === listCacheId && Array.isArray(lc.items) && lc.items.length && lcUsable) {
              items = slimBooks(lc.items);
              page = typeof lc.page === "number" && lc.page > 0 ? lc.page : 1;
              done = !!lc.done;
              shownCount = LIST_PAGE_SIZE;
              paintList();
              restoredList = true;
              if (window.__diagBeacon) {
                window.__diagBeacon(mode + "-restore-cache-" + items.length);
              }
            }
          } catch (e) { /* 缓存不可用就正常加载 */ }
        }
        if (!restoredList) void loadFirst(route.keyword || "");
        return wrap;
      }

      /* ================= 书籍详情 ================= */
      /* 详情+目录持久缓存的读写（详情页与阅读器恢复共用一份逻辑）：
         两个存储都读、都写。以前只在本地存储读不到时才看
         sessionStorage：先落盘的「只有信息、目录为空」版本一旦占住
         本地存储，后来完整目录因配额写不进本地、只存进 session 时，
         读取仍先拿到那个没目录的旧版本就返回，完整目录永远读不到
         ——页面每次被系统重载都重新跑引擎加载目录，目录就一直
         重复刷新。现在两边都读，优先取带完整目录的那份，其次取
         更新的那份；写入后回读校验，明确知道到底存没存下。 */

      /* 数据同步自动模式：tabs 首次加载（进书架/发现/我的）时启动。 */
      try { startAutoSync(); } catch (e) { /* 同步不影响看书 */ }
