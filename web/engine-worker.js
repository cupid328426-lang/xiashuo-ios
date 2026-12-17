/* X说书源引擎 Worker：QuickJS(WASM)+规则引擎只活在这个 Worker 里，
   不再进阅读页主线程。WASM 二进制已拆到同目录 quickjs.wasm
   （流式编译，见 quickjs.js 头部说明），
   Worker 启动不再解析 2.43MB 内嵌脚本。2026-12-12 保活实验：
   主页面让单个 Worker 跨 fetch、跨章保活整个阅读会话
   （协议 v2 轮次循环在主线程，见下方），只在切后台、
   离开阅读器、长闲置、大目录解析完、超时或累计 60 轮
   求值回收时 terminate——此前每章两次 spawn/terminate
   且重载紧跟追加后 3–4 秒。QuickJS 上下文/运行时每轮
   求值后释放，保活的只是 WASM 模块与 16MB 线性内存。
   网络请求仍回主页面走原来的代理/换服务器逻辑，Worker
   只负责跑一轮书源脚本求值。
   部署注意：本文件须与 quickjs.js、engine.js、quickjs.wasm
   放在同一目录（importScripts 相对路径，WASM 按 Worker 脚本
   URL 解析同目录）；主页面按 assets/engine-worker.js 加载，
   拆分部署时同步改写该路径。Worker 加载失败时主页面自动
   回退到主线程引擎，不影响使用。 */
self.window = self;
importScripts("/quickjs.js?v=9a1e6b3aaff2","/engine.js?v=5e66caf53fbd");

var QJS_INTRINSICS_DEFAULT = 4095;
var qjsEnginePromise = null;

var qjsWasmReadySent = false;
function loadQjsEngine() {
  if (!qjsEnginePromise) {
    var wasmStartedAt = Date.now();
    var p = (async function () {
      var g = self.__XiaShuoQJS;
      if (!g) throw new Error("QuickJS 引擎组件未加载");
      var module = await g.createEmscriptenModule({
        /* WASM 线性内存初始 16MB 是二进制声明下限（256 页），
           调小实例化失败；慢 fetch 前主线程 terminate 本
           Worker 整块归还，见协议 v2。 */
        callbacks: {
          callFunction: function () { return 0; },
          freeHostRef: function () { return undefined; },
          loadModuleSource: function () { return 0; },
          normalizeModule: function () { return 0; },
          shouldInterrupt: function () { return 0; },
        },
      });
      if (!qjsWasmReadySent) {
        qjsWasmReadySent = true;
        try {
          self.postMessage({ type: "diag", event: "wasm-ready-" +
            (self.__XiaShuoWasmCacheState || "unknown") + "-" + (Date.now() - wasmStartedAt) });
        } catch (e) { /* 信标失败不影响任务 */ }
      }
      return { ffi: new g.QuickJSAsyncFFI(module), module: module };
    })();
    qjsEnginePromise = p;
    p.catch(function () { if (qjsEnginePromise === p) qjsEnginePromise = null; });
  }
  return qjsEnginePromise;
}

/* 释放 WASM 引擎实例：模块堆只涨不缩，任务跑完后峰值内存一直
   被 qjsEnginePromise 引用着不放，阅读中叠上正文图层就触发
   iOS 重载 WebView。队列空闲后丢掉引用让 GC 回收整块 WASM
   内存；下个任务重新实例化（脚本已解析、文件走缓存，代价
   远小于常驻峰值）。正在跑的尝试自己持有 eng 引用，丢弃
   Promise 不会打断它。 */
function disposeQjsEngine() { qjsEnginePromise = null; }

function qjsExceptionMessage(eng, ctx, valuePtr) {
  var ffi = eng.ffi, module = eng.module;
  var exPtr = ffi.QTS_ResolveException(ctx, valuePtr);
  if (!exPtr) return "";
  var message = "";
  try {
    var dumpPtr = ffi.QTS_Dump(ctx, exPtr);
    if (dumpPtr) {
      var dumped = module.UTF8ToString(dumpPtr);
      try {
        var parsed = JSON.parse(dumped);
        if (parsed && typeof parsed === "object" && "message" in parsed) message = String(parsed.message == null ? "" : parsed.message);
        else if (typeof parsed === "string") message = parsed;
      } catch (e) { message = dumped; }
    }
  } catch (e) { /* 兜底文案 */ }
  if (exPtr !== valuePtr) ffi.QTS_FreeValuePointer(ctx, valuePtr);
  ffi.QTS_FreeValuePointer(ctx, exPtr);
  return message || "书源脚本执行失败";
}

async function qjsEvalRaw(eng, ctx, code, filename) {
  var ffi = eng.ffi, module = eng.module;
  var len = module.lengthBytesUTF8(code);
  var ptr = module._malloc(len + 1);
  try {
    module.stringToUTF8(code, ptr, len + 1);
    var valuePtr = await ffi.QTS_Eval_MaybeAsync(ctx, ptr, len, filename, 0, 0);
    var err = qjsExceptionMessage(eng, ctx, valuePtr);
    if (err) throw new Error(err);
    return valuePtr;
  } finally { module._free(ptr); }
}
async function qjsEvalVoid(eng, ctx, code, filename) {
  var v = await qjsEvalRaw(eng, ctx, code, filename);
  eng.ffi.QTS_FreeValuePointer(ctx, v);
}
async function qjsEvalString(eng, ctx, code, filename) {
  var ffi = eng.ffi, module = eng.module;
  var v = await qjsEvalRaw(eng, ctx, code, filename);
  try {
    var strPtr = ffi.QTS_GetString(ctx, v);
    return strPtr ? module.UTF8ToString(strPtr) : "";
  } finally { ffi.QTS_FreeValuePointer(ctx, v); }
}

var QJS_SHIM_SOURCE = [
  "var __fixedNow = __FIXED_NOW__;",
  "Date.now = function () { return __fixedNow; };",
  "globalThis.self = globalThis;",
  "globalThis.window = globalThis;",
  "globalThis.__fetchMiss = null;",
  "globalThis.__fetchCacheList = JSON.parse(globalThis.__fetchCacheJson || '[]');",
  "globalThis.console = { log: function () {}, info: function () {}, warn: function () {}, error: function () {}, debug: function () {} };",
  "globalThis.navigator = { userAgent: __UA_JSON__ };",
  "globalThis.setTimeout = function () { return 0; };",
  "globalThis.clearTimeout = function () {};",
  "function __filterHeaders(h) { var o = {}; for (var k in h) { var lk = String(k).toLowerCase(); if (lk === 'x-novel-timestamap' || lk === 'x-novel-public') continue; o[k] = h[k]; } return o; }",
  "function __headersEqual(a, b) { var ka = Object.keys(a), kb = Object.keys(b); if (ka.length !== kb.length) return false; for (var i = 0; i < ka.length; i++) { if (b[ka[i]] !== a[ka[i]]) return false; } return true; }",
  "function __findFetch(method, url, headers, body) { var fh = __filterHeaders(headers || {}); var list = globalThis.__fetchCacheList, i, e; for (i = 0; i < list.length; i++) { e = list[i]; if (e.method === method && e.url === url && e.body === body && __headersEqual(__filterHeaders(e.headers || {}), fh)) return e.response; } for (i = 0; i < list.length; i++) { e = list[i]; if (e.method === method && e.url === url && e.body === body) return e.response; } return null; }",
  "function __FakeXHR() { this._headers = {}; this._resHeaders = {}; this.status = 0; this.responseText = ''; this._method = 'GET'; this._url = ''; this._cookies = ''; }",
  "__FakeXHR.prototype.open = function (m, u) { this._method = String(m == null ? 'GET' : m); this._url = String(u == null ? '' : u); };",
  "__FakeXHR.prototype.setRequestHeader = function (k, v) { this._headers[String(k)] = String(v); };",
  "__FakeXHR.prototype.getAllResponseHeaders = function () { var s = ''; for (var k in this._resHeaders) s += k + ': ' + this._resHeaders[k] + '\\r\\n'; return s; };",
  "__FakeXHR.prototype.send = function (body) { var b = body == null ? null : String(body); var hit = __findFetch(this._method, this._url, this._headers, b); if (!hit) { globalThis.__fetchMiss = { method: this._method, url: this._url, headers: this._headers, body: b }; throw new Error('__FETCH_MISS__'); } if (hit.error) throw new Error(String(hit.error)); this.status = hit.status; this.responseText = hit.body; this._resHeaders = hit.headers || {}; this._cookies = hit.cookies || ''; };",
  "globalThis.XMLHttpRequest = __FakeXHR;",
  "function __utf8Encode(str) { var out = []; str = String(str == null ? '' : str); for (var i = 0; i < str.length; i++) { var c = str.charCodeAt(i); if (c < 0x80) out.push(c); else if (c < 0x800) { out.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F)); } else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < str.length && str.charCodeAt(i + 1) >= 0xDC00 && str.charCodeAt(i + 1) <= 0xDFFF) { var cp = 0x10000 + ((c - 0xD800) << 10) + (str.charCodeAt(i + 1) - 0xDC00); i++; out.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3F), 0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F)); } else if (c >= 0xD800 && c <= 0xDFFF) { out.push(0xEF, 0xBF, 0xBD); } else { out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F)); } } return out; }",
  "function __utf8Decode(bytes) { var codes = [], i = 0; while (i < bytes.length) { var c = bytes[i]; if (c < 0x80) { codes.push(c); i += 1; } else if (c >= 0xC2 && c < 0xE0 && i + 1 < bytes.length) { codes.push(((c & 0x1F) << 6) | (bytes[i + 1] & 0x3F)); i += 2; } else if (c >= 0xE0 && c < 0xF0 && i + 2 < bytes.length) { codes.push(((c & 0x0F) << 12) | ((bytes[i + 1] & 0x3F) << 6) | (bytes[i + 2] & 0x3F)); i += 3; } else if (c >= 0xF0 && c < 0xF5 && i + 3 < bytes.length) { var cp = ((c & 0x07) << 18) | ((bytes[i + 1] & 0x3F) << 12) | ((bytes[i + 2] & 0x3F) << 6) | (bytes[i + 3] & 0x3F); cp -= 0x10000; codes.push(0xD800 + (cp >> 10), 0xDC00 + (cp & 0x3FF)); i += 4; } else { codes.push(0xFFFD); i += 1; } } var parts = []; for (var j = 0; j < codes.length; j += 4096) parts.push(String.fromCharCode.apply(null, codes.slice(j, j + 4096))); return parts.join(''); }",
  "globalThis.TextEncoder = function TextEncoder() {};",
  "globalThis.TextEncoder.prototype.encode = function (s) { return new Uint8Array(__utf8Encode(s)); };",
  "globalThis.TextDecoder = function TextDecoder() {};",
  "globalThis.TextDecoder.prototype.decode = function (b) { if (b == null) return ''; var arr = []; for (var i = 0; i < b.length; i++) arr.push(b[i] & 0xFF); return __utf8Decode(arr); };",
  "var __B64T = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';",
  "globalThis.btoa = function (s) { s = String(s == null ? '' : s); var bytes = []; for (var i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i) & 0xFF); var parts = []; for (var j = 0; j < bytes.length; j += 3) { var a = bytes[j], b = j + 1 < bytes.length ? bytes[j + 1] : 0, c = j + 2 < bytes.length ? bytes[j + 2] : 0; var n = (a << 16) | (b << 8) | c; parts.push(__B64T.charAt((n >> 18) & 63) + __B64T.charAt((n >> 12) & 63) + (j + 1 < bytes.length ? __B64T.charAt((n >> 6) & 63) : '=') + (j + 2 < bytes.length ? __B64T.charAt(n & 63) : '=')); } return parts.join(''); };",
  "globalThis.atob = function (s) { s = String(s == null ? '' : s).replace(/[^A-Za-z0-9+/=]/g, ''); var bytes = [], v = 0, bits = 0; for (var i = 0; i < s.length; i++) { if (s.charAt(i) === '=') break; v = (v << 6) | __B64T.indexOf(s.charAt(i)); bits += 6; if (bits >= 8) { bits -= 8; bytes.push((v >> bits) & 0xFF); } } var parts = []; for (var j = 0; j < bytes.length; j += 4096) parts.push(String.fromCharCode.apply(null, bytes.slice(j, j + 4096))); return parts.join(''); };",
].join("\n");

function buildQjsShim(fixedNow, ua) {
  /* 请求缓存与任务 JSON 不再拼进 shim/call 源码：目录响应
     196KB、任务带整份书源脚本，拼成字符串字面量后 QuickJS
     还要整段解析转义，Worker 侧也多几份大字符串拷贝。
     改走 FFI 直接注入全局字符串（qjsSetGlobalString），
     shim 里 JSON.parse 取用。 */
  var uaJson = JSON.stringify(ua);
  return QJS_SHIM_SOURCE.replace("__FIXED_NOW__", String(fixedNow))
    .replace("__UA_JSON__", function () { return uaJson; });
}

/* 把大字符串直接注入 QuickJS 全局：QTS_NewString + SetProp，
   不经源码字面量解析。注入后释放本地引用，值由全局属性持有。 */
function qjsSetGlobalString(eng, ctx, name, value) {
  var ffi = eng.ffi, module = eng.module;
  function strPtr(str) {
    var len = module.lengthBytesUTF8(str);
    var ptr = module._malloc(len + 1);
    module.stringToUTF8(str, ptr, len + 1);
    return ptr;
  }
  var namePtr = strPtr(name), valuePtr = strPtr(value);
  var globalObj = 0, nameVal = 0, valueVal = 0;
  try {
    globalObj = ffi.QTS_GetGlobalObject(ctx);
    nameVal = ffi.QTS_NewString(ctx, namePtr);
    valueVal = ffi.QTS_NewString(ctx, valuePtr);
    ffi.QTS_SetProp(ctx, globalObj, nameVal, valueVal);
  } finally {
    if (valueVal) ffi.QTS_FreeValuePointer(ctx, valueVal);
    if (nameVal) ffi.QTS_FreeValuePointer(ctx, nameVal);
    if (globalObj) ffi.QTS_FreeValuePointer(ctx, globalObj);
    module._free(namePtr);
    module._free(valuePtr);
  }
}

async function qjsRunAttempt(eng, engineSource, task, cache, fixedNow, taskJson) {
  var ffi = eng.ffi;
  var rt = ffi.QTS_NewRuntime();
  /* QuickJS 堆上限 32MB：书源脚本/解密数组失控时先 GC 回收，
     不把 WASM 堆扩到 iOS 重载页面。正常目录/正文远低于此。 */
  if (ffi.QTS_RuntimeSetMemoryLimit) ffi.QTS_RuntimeSetMemoryLimit(rt, 33554432);
  var ctx = ffi.QTS_NewContext(rt, QJS_INTRINSICS_DEFAULT);
  try {
    var ua = (task.device && task.device.ua) || "";
    var taskJsonStr = taskJson || JSON.stringify(task);
    try {
      qjsSetGlobalString(eng, ctx, "__fetchCacheJson", JSON.stringify(cache));
      qjsSetGlobalString(eng, ctx, "__taskJson", taskJsonStr);
    } catch (e) {
      await qjsEvalVoid(eng, ctx,
        "globalThis.__fetchCacheJson = " + JSON.stringify(JSON.stringify(cache)) + ";" +
        "globalThis.__taskJson = " + JSON.stringify(taskJsonStr) + ";", "inject.js");
    }
    await qjsEvalVoid(eng, ctx, buildQjsShim(fixedNow, ua), "shim.js");
    await qjsEvalVoid(eng, ctx, engineSource, "engine.js");
    var callCode =
      "globalThis.__out = (function () {\n" +
      "  try { return JSON.stringify(handleTask(JSON.parse(globalThis.__taskJson))); }\n" +
      "  catch (e) { return JSON.stringify({ ok: false, error: String(e && e.message ? e.message : e), state: null, effects: [] }); }\n" +
      "})();";
    await qjsEvalVoid(eng, ctx, callCode, "call.js");
    var out = await qjsEvalString(eng, ctx, "globalThis.__out", "out.js");
    var missJson = await qjsEvalString(eng, ctx, "globalThis.__fetchMiss ? JSON.stringify(globalThis.__fetchMiss) : ''", "miss.js");
    var miss = null;
    if (missJson) { try { miss = JSON.parse(missJson); } catch (e) { miss = null; } }
    /* 结果以 JSON 字符串原样交回：大目录结果在 Worker 里
       再 parse 成对象图 + postMessage 克隆是双份峰值，
       主线程拿到字符串 parse 一次即可。 */
    return { resultJson: out, miss: miss };
  } finally {
    ffi.QTS_FreeContext(ctx);
    ffi.QTS_FreeRuntime(rt);
  }
}

var QJS_MAX_ROUNDS = 40;
/* deadline（毫秒时间戳，0 = 不设）：给分类书单这类「加载不出来就该
   尽快认输」的任务用。书源脚本拿到一次失败响应后，常会换个地址
   接着重试，接口整体不可用时能一直试满 40 轮、每轮请求又能等上
   几分钟，页面就永远停在「加载中」像无限循环，还占住串行队列让
   后面切换的分类也跟着卡死。带截止时间的任务：每轮先查截止时间，
   请求本身也会被钳到剩余时间（见 directFetchOnce），连续 3 次请求
   失败就直接判定加载失败、结束任务，把失败原因交回页面显示，
   用户可以马上切换到别的分类。不带截止时间的任务（登录等
   action）行为完全不变。 */
/* 最后一次请求的诊断信息（状态码/连接错误/接口返回的 message）：
   书源脚本常把请求失败自己吞掉、返回空结果（正文规则就是
   try/catch 后返回空字符串），页面只看到「加载失败」却不知道
   是超时、服务器挂了还是登录失效。把诊断附在结果上带回页面，
   空结果时能把真实原因显示给用户。 */
function fetchDiagOf(response) {
  if (!response) return null;
  var diag = { status: response.status || 0 };
  if (response.error) {
    diag.error = String(response.error);
    return diag;
  }
  if (diag.status >= 400) diag.error = "服务器返回 HTTP " + diag.status;
  try {
    var obj = JSON.parse(response.body || "");
    if (obj && obj.message && obj.code != null && Number(obj.code) !== 0 && Number(obj.code) !== 200) {
      diag.code = obj.code;
      diag.message = String(obj.message);
    }
  } catch (e) { /* 不是 JSON 就没有接口 message */ }
  return diag;
}
async function runEngineTask(engineSource, task, doFetch, onFetch, deadline) {
  var eng = await loadQjsEngine();
  var cache = [];
  var fixedNow = Date.now();
  /* 任务里带整份书源脚本，每轮请求重跑都重新序列化一遍是白白的
     CPU/内存峰值；序列化一次，每轮复用同一串。 */
  var taskJson = JSON.stringify(task);
  var errStreak = 0;
  var lastFetchDiag = null;
  for (var round = 0; round < QJS_MAX_ROUNDS; round++) {
    if (deadline && Date.now() > deadline) {
      throw new Error("加载超时：暂时加载不出来，可以稍后重试");
    }
    var roundStartedAt = Date.now();
    var r = await qjsRunAttempt(eng, engineSource, task, cache, fixedNow, taskJson);
    /* 分段信标：每轮 QuickJS 求值耗时（解密/规则处理都在这一段），
       与主页面 fetch-start/done 对齐后能分清慢在网络还是引擎。 */
    try {
      self.postMessage({ type: "diag", event: "round-" + (round + 1) + "-" +
        (Date.now() - roundStartedAt) + (r.miss ? "-miss" : "-ok") });
    } catch (e) { /* 信标失败不影响任务 */ }
    if (!r.miss) {
      var result;
      try { result = JSON.parse(r.resultJson); } catch (e) { throw new Error("引擎返回了无法解析的结果"); }
      if (lastFetchDiag && result && typeof result === "object") result.__diag = lastFetchDiag;
      return result;
    }
    if (onFetch) onFetch({ step: round + 1, url: r.miss.url });
    var response = await doFetch(r.miss);
    lastFetchDiag = fetchDiagOf(response);
    var entry = { method: r.miss.method, url: r.miss.url, headers: r.miss.headers, body: r.miss.body, response: response };
    cache.push(entry);
    if (deadline) {
      if (response && response.error) {
        errStreak++;
        if (errStreak >= 3) throw new Error(response.error);
      } else errStreak = 0;
    }
  }
  throw new Error("单个任务的请求次数过多，已取消");
}

/* ---- Worker 任务协议 ----
   协议 v2（当前主页面）：轮次循环在主线程，Worker 只跑一轮求值。
   主页面 -> {type:"attempt", id, task, cache, fixedNow, round}
   Worker -> {type:"attemptDone", id, resultJson, miss}（结果 JSON 字符串直传，主线程 parse 一次）
     miss 非空表示撞上未缓存请求：主页面发 fetch，响应回来
     同一 Worker 跑下一轮（跨 fetch、跨章保活整个阅读会话，
     只切后台/离开阅读器/长闲置/回收边界才 terminate）。
   协议 v1（兼容旧主页面缓存）：{type:"task", id, task, deadline}
   Worker -> {type:"fetch", id, reqId, req}   主页面回 {type:"fetchResult", reqId, response}
   Worker -> {type:"progress", id, step, url}
   Worker -> {type:"done", id, result} | {type:"error", id, message} */
var fetchWaiters = {};
var fetchSeq = 0;
self.onmessage = function (e) {
  var msg = e.data || {};
  if (msg.type === "fetchResult") {
    var w = fetchWaiters[msg.reqId];
    if (w) { delete fetchWaiters[msg.reqId]; w(msg.response); }
    return;
  }
  if (msg.type === "attempt") {
    var attemptId = msg.id;
    var attemptStartedAt = Date.now();
    loadQjsEngine().then(function (eng) {
      return qjsRunAttempt(eng, self.__ENGINE_SOURCE__, msg.task,
        Array.isArray(msg.cache) ? msg.cache : [], msg.fixedNow || Date.now(),
        JSON.stringify(msg.task));
    }).then(function (out) {
      try {
        self.postMessage({ type: "diag", event: "round-" + (msg.round || 1) + "-" +
          (Date.now() - attemptStartedAt) + (out.miss ? "-miss" : "-ok") });
      } catch (e) { /* 信标失败不影响任务 */ }
      self.postMessage({ type: "attemptDone", id: attemptId, resultJson: out.resultJson, miss: out.miss || null });
    }, function (err) {
      self.postMessage({ type: "error", id: attemptId,
        message: err instanceof Error ? err.message : String(err) });
    });
    return;
  }
  if (msg.type !== "task") return;
  var id = msg.id;
  var doFetch = function (req) {
    return new Promise(function (resolve) {
      var reqId = ++fetchSeq;
      fetchWaiters[reqId] = resolve;
      self.postMessage({ type: "fetch", id: id, reqId: reqId, req: req });
    });
  };
  var onFetch = function (p) {
    self.postMessage({ type: "progress", id: id, step: p.step, url: p.url });
  };
  runEngineTask(self.__ENGINE_SOURCE__, msg.task, doFetch, onFetch, msg.deadline || 0).then(function (result) {
    self.postMessage({ type: "done", id: id, result: result });
  }, function (err) {
    self.postMessage({ type: "error", id: id, message: err instanceof Error ? err.message : String(err) });
  });
};
self.postMessage({ type: "ready", proto: 2 });
