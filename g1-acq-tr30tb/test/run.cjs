/* 土区 30TB 单条映射的 Loon 运行时模拟。
 * 用法: node test/run.cjs
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");
const SCRIPT = "g1-acq-tr-30tb.js";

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

function run(url, responseBody) {
  const source = fs.readFileSync(path.join(ROOT, SCRIPT), "utf8");
  const calls = [];
  const sandbox = {
    console: { log() {} },
    $request: { url: url, method: "GET", headers: { Host: "one.google.com" } },
    $done(payload) { calls.push(payload); }
  };
  if (responseBody !== undefined) {
    sandbox.$response = { status: 200, headers: { "Content-Type": "application/json" }, body: responseBody };
  }
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: SCRIPT });
  assertEqual(calls.length, 1, "应只调用一次 $done()");
  return calls[0];
}

check("目标编号被替换", () => {
  const out = run("https://one.google.com/ai?hl=zh", '{"sku":"g1.ios.30tb.ai.pro.m"}');
  assertEqual(out.body, '{"sku":"com.google.one.30tb.m"}');
});

check("多处出现全部替换", () => {
  const out = run("https://one.google.com/ai?", "a=g1.ios.30tb.ai.pro.m&b=g1.ios.30tb.ai.pro.m");
  assertEqual(out.body, "a=com.google.one.30tb.m&b=com.google.one.30tb.m");
});

check("前后紧邻标点也能命中", () => {
  const out = run("https://one.google.com/ai?", "(g1.ios.30tb.ai.pro.m),");
  assertEqual(out.body, "(com.google.one.30tb.m),");
});

check("别的 30TB 编号不动", () => {
  const body = "g1.ios.30tb.m+g1.ios.30tb.ai.m+g1.ios.20tb.m.v2";
  assertEqual(Object.keys(run("https://one.google.com/ai?", body)).length, 0, "无命中应原样放行");
});

check("超集编号不被误伤", () => {
  const body = "g1.ios.30tb.ai.pro.m2";
  assertEqual(Object.keys(run("https://one.google.com/ai?", body)).length, 0, "m2 不是 m");
});

check("前缀粘字母不命中", () => {
  const body = "xg1.ios.30tb.ai.pro.m";
  assertEqual(Object.keys(run("https://one.google.com/ai?", body)).length, 0, "前面粘字母不算独立 token");
});

check("非 /ai? 路径放行", () => {
  const out = run("https://one.google.com/plans", "g1.ios.30tb.ai.pro.m");
  assertEqual(Object.keys(out).length, 0);
});

check("非 one.google.com 域名放行", () => {
  const out = run("https://example.com/ai?", "g1.ios.30tb.ai.pro.m");
  assertEqual(Object.keys(out).length, 0);
});

check("非文本响应放行且不崩", () => {
  const out = run("https://one.google.com/ai?", undefined);
  assertEqual(Object.keys(out).length, 0);
});

check("不碰本地存储（脚本里没有 $persistentStore）", () => {
  const source = fs.readFileSync(path.join(ROOT, SCRIPT), "utf8");
  assert(source.indexOf("$persistentStore") === -1, "不应引用 $persistentStore");
  assert(source.indexOf("$httpClient") === -1, "不应引用 $httpClient");
});

check("插件只挂一条脚本，且指向本目录脚本", () => {
  const plugin = fs.readFileSync(path.join(ROOT, "g1-acq-tr-30tb.plugin"), "utf8");
  const lines = plugin.split("\n").filter(line => line.indexOf("script-path=") !== -1);
  assertEqual(lines.length, 1, "应只有一条脚本");
  const url = /script-path=(\S+?)(?:,|$)/.exec(lines[0].trim())[1];
  assertEqual(url.split("/").pop().split("?")[0], SCRIPT);
  assert(/hostname\s*=\s*one\.google\.com/.test(plugin), "MITM 缺 one.google.com");
  assert(/REJECT-NO-DROP/.test(plugin), "缺 UDP 443 拦截");
});

process.stdout.write("\n" + passed + " passed, " + failures.length + " failed\n\n");
if (failures.length) process.exit(1);
