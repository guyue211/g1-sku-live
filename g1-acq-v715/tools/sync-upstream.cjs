/* 从上游拉取 crhywun/g1-acq 的两个脚本，打上本地补丁后写回本目录。
 *
 * 用法:
 *   node tools/sync-upstream.cjs            # 拉取 + 打补丁 + 写入
 *   node tools/sync-upstream.cjs --check    # 只校验当前文件是否等于「上游 + 补丁」
 *
 * 补丁只改 mapping-config 生成块（两个脚本里逐字节相同的那个块），共三处：
 *   1. validSku / validPrefix 的命名空间白名单加 chrome / GoogleMobile / Gmail / Maps / calendar；
 *   2. presets() 末尾追加五条 30TB 分应用模板，源同为 g1.ios.20tb.m.v2；
 *   3. 校验失败提示里补上 com.google.* 的说法。
 *
 * 上游其余部分保持原样，两个脚本的生成块仍然逐字节相同。
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const https = require("node:https");
const crypto = require("node:crypto");

const ROOT = path.resolve(__dirname, "..");
const UPSTREAM = "https://gitlab.com/crhywun/g1-acq/-/raw/v7.15.0/";
const FILES = ["g1-acq.js", "g1-sku-report.js"];

const BEGIN = "// BEGIN GENERATED MAPPING CONFIG";
const END = "// END GENERATED MAPPING CONFIG";

const NS_OLD = "com\\.google\\.(?:one|gemini)\\.";
const NS_NEW = "com\\.google\\.(?:one|gemini|chrome|GoogleMobile|Gmail|Maps|calendar)\\.";

const MESSAGE_OLD = "目标需为 g1.、com.google.one. 或 com.google.gemini. 编号。";
const MESSAGE_NEW = "目标需为 g1. 或 com.google.* 编号。";

const PRESET_ANCHOR = [
  '          { match: "prefix", from: SOURCE_PREFIX, to: "g1.2tb.ai.12months_ip_90p", enabled: true }',
  "        ]",
  "      }",
  "    ];"
].join("\n");

const APP_TARGETS = [
  ["chrome", "Chrome", "com.google.chrome.ios.30tb.m"],
  ["google", "Google App", "com.google.GoogleMobile.30tb.m"],
  ["gmail", "Gmail", "com.google.Gmail.30tb.m"],
  ["maps", "Maps", "com.google.Maps.30tb.m"],
  ["calendar", "Calendar", "com.google.calendar.30tb.m"]
];

const APP_PRESETS = APP_TARGETS.map(function (row) {
  const id = row[0];
  const label = row[1];
  const target = row[2];
  return [
    "      {",
    '        id: "app-30tb-' + id + '",',
    '        title: "30TB · ' + label + ' 商品",',
    '        description: "把 20TB 入口编号换到 ' + label + ' 的 30TB 商品；同一源只能指向一个目标，与其他 30TB 分应用模板、土区 20TB、Ultra 75p 共用该源，以最后应用的为准。",',
    "        rules: [",
    '          { match: "exact", from: "g1.ios.20tb.m.v2", to: "' + target + '", enabled: true }',
    "        ]",
    "      }"
  ].join("\n");
}).join(",\n");

const PRESET_REPLACEMENT = PRESET_ANCHOR.replace(/\n    \];$/, ",\n" + APP_PRESETS + "\n    ];");

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function get(url, redirects) {
  return new Promise(function (resolve, reject) {
    if ((redirects || 0) > 5) return reject(new Error("重定向过多: " + url));
    https.get(url, function (response) {
      if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        response.resume();
        return resolve(get(response.headers.location, (redirects || 0) + 1));
      }
      if (response.statusCode !== 200) {
        response.resume();
        return reject(new Error(url + " -> HTTP " + response.statusCode));
      }
      const chunks = [];
      response.on("data", function (chunk) { chunks.push(chunk); });
      response.on("end", function () { resolve(Buffer.concat(chunks).toString("utf8")); });
    }).on("error", reject);
  });
}

function splitBlock(source, name) {
  const start = source.indexOf(BEGIN);
  const end = source.indexOf(END);
  assert(start !== -1 && end > start, name + " 缺少 mapping-config 生成块标记");
  return {
    head: source.slice(0, start),
    block: source.slice(start + BEGIN.length, end),
    tail: source.slice(end)
  };
}

function patchBlock(block, name) {
  let out = block;
  const count = out.split(NS_OLD).length - 1;
  assert(count >= 2, name + " 生成块里命名空间正则少于 2 处，上游结构变了");
  out = out.split(NS_OLD).join(NS_NEW);

  assert(out.indexOf(MESSAGE_OLD) !== -1, name + " 找不到校验提示原文");
  out = out.replace(MESSAGE_OLD, MESSAGE_NEW);

  assert(out.indexOf(PRESET_ANCHOR) !== -1, name + " 找不到 presets() 末尾锚点");
  assert(out.indexOf('id: "app-30tb-chrome"') === -1, name + " 已经打过补丁");
  out = out.replace(PRESET_ANCHOR, PRESET_REPLACEMENT);
  return out;
}

async function main() {
  const check = process.argv.slice(2).includes("--check");
  let drifted = 0;

  for (const name of FILES) {
    const upstream = await get(UPSTREAM + name);
    const parts = splitBlock(upstream, name);
    const patched = parts.head + BEGIN + patchBlock(parts.block, name) + parts.tail;

    const destination = path.join(ROOT, name);
    const current = fs.existsSync(destination) ? fs.readFileSync(destination, "utf8") : "";
    const digest = crypto.createHash("sha256").update(patched).digest("hex");

    if (check) {
      if (current !== patched) {
        drifted += 1;
        console.log("stale  " + name + "（应为 " + digest.slice(0, 16) + "…）");
      } else {
        console.log("ok     " + name + "  sha256=" + digest);
      }
      continue;
    }

    if (current !== patched) fs.writeFileSync(destination, patched);
    console.log("wrote  " + name + "  sha256=" + digest);
  }

  if (check) {
    if (drifted) {
      console.log("\n" + drifted + " 个文件与「上游 + 补丁」不一致；运行 node tools/sync-upstream.cjs");
      process.exit(1);
    }
    console.log("\n全部与「上游 + 补丁」一致");
  }
}

main().catch(function (error) {
  console.error(error.message);
  process.exit(1);
});
