/* Loon 运行时模拟 + 断言。
 * 用法: node test/loon-sim.cjs
 *
 * 目的：在不上真机的前提下，按 Loon 的 Script API（$request / $response /
 * $persistentStore / $done）跑一遍移植后的两个脚本，确认：
 *   1. 默认三条映射改写正确，精确规则优先于前缀规则；
 *   2. 管理页 POST 应用模板能落库，下一次响应改写读取新规则；
 *   3. 管理页 GET / format=json / 越权 POST 的应答符合预期；
 *   4. 插件文件里的 script-path 与仓库内脚本内容一致（防漂移）。
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");


const ROOT = path.resolve(__dirname, "..");
const REWRITER = "g1-acq.js";
const REPORT = "g1-sku-report.js";

let passed = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    passed += 1;
    process.stdout.write("  ok   " + name + "\n");
  } catch (error) {
    failures.push(name + ": " + error.message);
    process.stdout.write("  FAIL " + name + "\n         " + error.message + "\n");
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function assertEqual(actual, expected, message) {
  if (actual !== expected) {
    throw new Error((message ? message + " — " : "") + "期望 " + JSON.stringify(expected) +
      "，实际 " + JSON.stringify(actual));
  }
}

/* ---------- Loon 侧存储：$persistentStore 的字符串 KV ---------- */

function makeStore(seed) {
  const map = new Map(Object.entries(seed || {}));
  return {
    map,
    read(key) {
      return map.has(key) ? map.get(key) : null;
    },
    write(value, key) {
      if (value === undefined || value === null) {
        map.delete(key);
      } else {
        map.set(key, String(value));
      }
      return true;
    }
  };
}

/* ---------- 跑一次脚本，返回 $done 的载荷 ---------- */

function runScript(file, store, request, response) {
  const source = fs.readFileSync(path.join(ROOT, file), "utf8");
  const calls = [];
  const sandbox = {
    console: { log() {} },
    $request: request,
    $persistentStore: store,
    $done(payload) {
      calls.push(payload);
    }
  };
  if (response) sandbox.$response = response;
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: file });
  assertEqual(calls.length, 1, file + " 应只调用一次 $done()");
  return calls[0];
}

function rewrite(store, url, body) {
  return runScript(REWRITER, store,
    { url: url, method: "GET", headers: { Host: "one.google.com" } },
    { status: 200, headers: { "Content-Type": "application/json" }, body: body });
}

function page(store, url, request) {
  return runScript(REPORT, store,
    Object.assign({ url: url, method: "GET", headers: { Host: "one.google.com" } }, request || {}));
}

function postPreset(store, preset, revision) {
  const body = "action=preset&revision=" + encodeURIComponent(revision) + "&preset=" + encodeURIComponent(preset);
  return page(store, "https://one.google.com/g1-sku-report", {
    method: "POST",
    headers: {
      Host: "one.google.com",
      Origin: "https://one.google.com",
      "Sec-Fetch-Site": "same-origin",
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: body
  });
}

function revisionOf(html) {
  const match = /name=revision value="([^"]+)"/.exec(html);
  assert(match, "管理页 HTML 里没有 revision 隐藏域");
  return match[1];
}

/* ---------- 场景 ---------- */

process.stdout.write("\n[1] 默认配置：三条内置映射\n");

check("2TB 前缀 → g1.2tb.ai.12months_ip_90p", () => {
  const store = makeStore();
  const body = "{\"sku\":\"g1.ios.2tb.m.ip_3mo_75p.acq\"}";
  const out = rewrite(store, "https://one.google.com/ai?hl=zh", body);
  assertEqual(out.body, "{\"sku\":\"g1.2tb.ai.12months_ip_90p\"}");
});

check("20TB 精确 → g1.20tb.3months_ip_75p.acq", () => {
  const store = makeStore();
  const out = rewrite(store, "https://one.google.com/ai?", "x:g1.ios.20tb.m.v2:y");
  assertEqual(out.body, "x:g1.20tb.3months_ip_75p.acq:y");
});

check("30TB 精确 → g1.ai.ultra.3months_ip_75p.acq", () => {
  const store = makeStore();
  const out = rewrite(store, "https://one.google.com/ai?", "\"g1.ios.30tb.ai.pro.m\"");
  assertEqual(out.body, "\"g1.ai.ultra.3months_ip_75p.acq\"");
});

check("三条同时命中，只改写编号不动周边文本", () => {
  const store = makeStore();
  const body = "a=g1.ios.2tb.m.ip_3mo_75p.acq&b=g1.ios.20tb.m.v2&c=g1.ios.30tb.ai.pro.m";
  const out = rewrite(store, "https://one.google.com/ai?", body);
  assertEqual(out.body,
    "a=g1.2tb.ai.12months_ip_90p&b=g1.20tb.3months_ip_75p.acq&c=g1.ai.ultra.3months_ip_75p.acq");
});

check("非 /ai? 路径不改写", () => {
  const store = makeStore();
  const out = rewrite(store, "https://one.google.com/plans", "g1.ios.20tb.m.v2");
  assertEqual(out.body, undefined, "非 /ai? 应原样放行");
  assertEqual(Object.keys(out).length, 0);
});

check("非 one.google.com 域名直接放行", () => {
  const store = makeStore();
  const out = rewrite(store, "https://example.com/ai?", "g1.ios.20tb.m.v2");
  assertEqual(Object.keys(out).length, 0);
});

check("非文本响应不改写、不崩", () => {
  const store = makeStore();
  const out = runScript(REWRITER, store,
    { url: "https://one.google.com/ai?", method: "GET", headers: {} },
    { status: 200, headers: {}, body: undefined });
  assertEqual(Object.keys(out).length, 0);
});

check("采集记录写入本地存储", () => {
  const store = makeStore();
  rewrite(store, "https://one.google.com/ai?", "g1.ios.20tb.m.v2");
  assert(store.map.has("g1.sku.scan.v1"), "缺少 g1.sku.scan.v1");
  assert(store.map.has("g1.pro.annual.test.v1"), "缺少 g1.pro.annual.test.v1");
  const record = JSON.parse(store.map.get("g1.pro.annual.test.v1"));
  assertEqual(record.hitCount, 1);
  assertEqual(record.status, "rewritten");
});

process.stdout.write("\n[2] 管理页与模板\n");

check("GET 管理页返回 HTML，带版本与模板卡片", () => {
  const store = makeStore();
  const out = page(store, "https://one.google.com/g1-sku-report");
  assertEqual(out.response.status, 200);
  assertEqual(out.response.headers["Content-Type"], "text/html; charset=utf-8");
  assert(out.response.body.indexOf("本机脚本已接管") !== -1, "缺少接管横幅");
  assert(out.response.body.indexOf("v7.15.0") !== -1, "缺少版本号");
  assert(out.response.body.indexOf("应用模板") !== -1, "缺少模板按钮");
  assert(out.response.body.indexOf("土区 30TB") !== -1, "缺少土区 30TB 模板");
});

check("GET ?format=json 返回结构化报告", () => {
  const store = makeStore();
  const out = page(store, "https://one.google.com/g1-sku-report?format=json");
  assertEqual(out.response.status, 200);
  const report = JSON.parse(out.response.body);
  assertEqual(report.reportVersion, "v7.15.0");
  assertEqual(report.mappingConfig.rules.length, 3);
  assertEqual(report.mappingConfig.status, "default");
});

check("应用 1 元 Pro 模板后，两条精确规则生效", () => {
  const store = makeStore();
  const html = page(store, "https://one.google.com/g1-sku-report").response.body;
  const saved = postPreset(store, "pro-1yuan", revisionOf(html));
  assertEqual(saved.response.status, 303, "应用模板应 303 回跳");
  const one = rewrite(store, "https://one.google.com/ai?", "g1.ios.2tb.ai.m");
  assertEqual(one.body, "com.google.gemini.2tb.ai.m.3month_ip_99p");
  const two = rewrite(store, "https://one.google.com/ai?", "g1.ios.ai.2tb.m.ip_3mo_75p.acq");
  assertEqual(two.body, "com.google.gemini.2tb.ai.m.3month_ip_99p");
});

check("应用 1 元 Pro 模板不影响默认 2TB 前缀 90p 规则", () => {
  const store = makeStore();
  const html = page(store, "https://one.google.com/g1-sku-report").response.body;
  postPreset(store, "pro-1yuan", revisionOf(html));
  const out = rewrite(store, "https://one.google.com/ai?", "g1.ios.2tb.m.ip_3mo_75p.acq");
  assertEqual(out.body, "g1.2tb.ai.12months_ip_90p");
});

check("应用土区 30TB 模板 → com.google.one.30tb.m", () => {
  const store = makeStore();
  const html = page(store, "https://one.google.com/g1-sku-report").response.body;
  assertEqual(postPreset(store, "tr-ultra-30tb", revisionOf(html)).response.status, 303);
  const out = rewrite(store, "https://one.google.com/ai?", "g1.ios.30tb.ai.pro.m");
  assertEqual(out.body, "com.google.one.30tb.m");
});

check("应用土区 20TB 模板 → g1.ios.20tb.m", () => {
  const store = makeStore();
  const html = page(store, "https://one.google.com/g1-sku-report").response.body;
  postPreset(store, "tr-ultra-20tb", revisionOf(html));
  const out = rewrite(store, "https://one.google.com/ai?", "g1.ios.20tb.m.v2");
  assertEqual(out.body, "g1.ios.20tb.m");
});

check("应用 Ultra 75p 模板同时改 20TB 与 30TB", () => {
  const store = makeStore();
  const html = page(store, "https://one.google.com/g1-sku-report").response.body;
  postPreset(store, "ultra-75p", revisionOf(html));
  const out = rewrite(store, "https://one.google.com/ai?", "g1.ios.20tb.m.v2+g1.ios.30tb.ai.pro.m");
  assertEqual(out.body, "g1.20tb.3months_ip_75p.acq+g1.ai.ultra.3months_ip_75p.acq");
});

process.stdout.write("\n[2b] 30TB 分应用模板\n");

const APP_TARGETS = [
  ["app-30tb-chrome", "com.google.chrome.ios.30tb.m"],
  ["app-30tb-google", "com.google.GoogleMobile.30tb.m"],
  ["app-30tb-gmail", "com.google.Gmail.30tb.m"],
  ["app-30tb-maps", "com.google.Maps.30tb.m"],
  ["app-30tb-calendar", "com.google.calendar.30tb.m"]
];

APP_TARGETS.forEach(function (pair) {
  check("应用 " + pair[0] + " → " + pair[1], () => {
    const store = makeStore();
    const html = page(store, "https://one.google.com/g1-sku-report").response.body;
    assertEqual(postPreset(store, pair[0], revisionOf(html)).response.status, 303, "应用模板应 303");
    const out = rewrite(store, "https://one.google.com/ai?", "g1.ios.20tb.m.v2");
    assertEqual(out.body, pair[1]);
  });
});

check("分应用模板共用同一个源，后应用的覆盖前一个", () => {
  const store = makeStore();
  let html = page(store, "https://one.google.com/g1-sku-report").response.body;
  postPreset(store, "app-30tb-gmail", revisionOf(html));
  html = page(store, "https://one.google.com/g1-sku-report").response.body;
  postPreset(store, "app-30tb-maps", revisionOf(html));
  const out = rewrite(store, "https://one.google.com/ai?", "g1.ios.20tb.m.v2");
  assertEqual(out.body, "com.google.Maps.30tb.m");
  const report = JSON.parse(page(store, "https://one.google.com/g1-sku-report?format=json").response.body);
  const sources = report.mappingConfig.rules
    .filter(rule => rule.from === "g1.ios.20tb.m.v2" && rule.enabled)
    .map(rule => rule.to);
  assertEqual(sources.length, 1, "同一源只应有一条启用规则");
  assertEqual(sources[0], "com.google.Maps.30tb.m");
});

check("管理页列出五张分应用模板卡片", () => {
  const store = makeStore();
  const html = page(store, "https://one.google.com/g1-sku-report").response.body;
  ["Chrome", "Google App", "Gmail", "Maps", "Calendar"].forEach(label => {
    assert(html.indexOf("30TB · " + label + " 商品") !== -1, "缺少模板卡片 " + label);
  });
});

process.stdout.write("\n[2c] 边界\n");

check("过期 revision 提交被拒 409", () => {
  const store = makeStore();
  const out = postPreset(store, "ultra-75p", "0".repeat(48));
  assertEqual(out.response.status, 409);
});

check("缺少 Origin 的 POST 被拒 403", () => {
  const store = makeStore();
  const out = page(store, "https://one.google.com/g1-sku-report", {
    method: "POST",
    headers: { Host: "one.google.com", "Content-Type": "application/x-www-form-urlencoded" },
    body: "action=reset&revision=" + "0".repeat(48)
  });
  assertEqual(out.response.status, 403);
});

check("非管理页路径请求阶段放行", () => {
  const store = makeStore();
  const out = page(store, "https://one.google.com/ai?hl=zh");
  assertEqual(Object.keys(out).length, 0);
});

process.stdout.write("\n[3] 插件文件与脚本一致性\n");

check("插件里的两个 script-path 指向本目录同名脚本", () => {
  const plugin = fs.readFileSync(path.join(ROOT, "g1-acq.plugin"), "utf8");
  const paths = plugin.split("\n")
    .filter(line => line.indexOf("script-path=") !== -1)
    .map(line => /script-path=(\S+?)(?:,|$)/.exec(line.trim())[1]);
  assertEqual(paths.length, 2, "应有两条脚本");
  paths.forEach(url => {
    const name = url.split("/").pop().split("?")[0];
    assert(fs.existsSync(path.join(ROOT, name)), "插件引用了不存在的脚本 " + name);
  });
});

check("插件含 MITM 与 QUIC 拦截规则", () => {
  const plugin = fs.readFileSync(path.join(ROOT, "g1-acq.plugin"), "utf8");
  assert(/\[MITM\]/i.test(plugin), "缺少 MITM 段");
  assert(/hostname\s*=\s*one\.google\.com/.test(plugin), "MITM 未包含 one.google.com");
  assert(/REJECT-NO-DROP/.test(plugin), "缺少 UDP 443 拦截");
  assert(/requires-body=true/.test(plugin), "缺少 requires-body=true");
});

check("两个脚本的 mapping-config 生成块逐字节相同", () => {
  const block = name => {
    const text = fs.readFileSync(path.join(ROOT, name), "utf8");
    const start = text.indexOf("// BEGIN GENERATED MAPPING CONFIG");
    const end = text.indexOf("// END GENERATED MAPPING CONFIG");
    assert(start !== -1 && end > start, name + " 缺少生成块标记");
    return text.slice(start, end);
  };
  assertEqual(block("g1-acq.js"), block("g1-sku-report.js"));
});

check("补丁三处都在：命名空间白名单、五条分应用模板、校验提示", () => {
  ["g1-acq.js", "g1-sku-report.js"].forEach(name => {
    const text = fs.readFileSync(path.join(ROOT, name), "utf8");
    assert(text.indexOf("com\\.google\\.(?:one|gemini|chrome|GoogleMobile|Gmail|Maps|calendar)\\.") !== -1,
      name + " 命名空间白名单未扩展");
    assert(text.indexOf('id: "app-30tb-chrome"') !== -1, name + " 缺少分应用模板");
    assert(text.indexOf("目标需为 g1. 或 com.google.* 编号。") !== -1, name + " 校验提示未更新");
  });
});

check("脚本与上游 v7.15.0 的差异只在生成块内", () => {
  // 生成块以外的部分（含版本号、改写主循环）必须与上游一致；
  // 与线上上游的完整比对由 tools/sync-upstream.cjs --check 负责。
  const text = fs.readFileSync(path.join(ROOT, "g1-acq.js"), "utf8");
  assert(text.indexOf('var VERSION = "g1-acq-v7.15-mappings";') !== -1, "运行时版本串被改动");
  const report = fs.readFileSync(path.join(ROOT, "g1-sku-report.js"), "utf8");
  assert(report.indexOf('var VERSION = "v7.15.0";') !== -1, "管理页版本串被改动");
});

process.stdout.write("\n" + passed + " passed, " + failures.length + " failed\n\n");
if (failures.length) process.exit(1);
