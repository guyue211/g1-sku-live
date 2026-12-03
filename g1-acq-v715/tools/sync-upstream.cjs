/* 从上游拉取 crhywun/g1-acq 的两个脚本，逐字节写回本目录。
 *
 * 用法:
 *   node tools/sync-upstream.cjs            # 拉取并写入
 *   node tools/sync-upstream.cjs --check    # 只校验当前文件是否与上游一致
 *
 * 不做任何本地修改：本目录的脚本与上游 v7.15.0 逐字节相同。
 * 换上游版本时改下面的 UPSTREAM 常量，重跑，再改插件里的 ?v= 串。
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const https = require("node:https");
const crypto = require("node:crypto");

const ROOT = path.resolve(__dirname, "..");
const UPSTREAM = "https://gitlab.com/crhywun/g1-acq/-/raw/v7.15.0/";
const FILES = ["g1-acq.js", "g1-sku-report.js"];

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

async function main() {
  const check = process.argv.slice(2).includes("--check");
  let drifted = 0;

  for (const name of FILES) {
    const upstream = await get(UPSTREAM + name);
    const destination = path.join(ROOT, name);
    const current = fs.existsSync(destination) ? fs.readFileSync(destination, "utf8") : "";
    const digest = crypto.createHash("sha256").update(upstream).digest("hex");

    if (check) {
      if (current !== upstream) {
        drifted += 1;
        console.log("stale  " + name + "（上游 " + digest.slice(0, 16) + "…）");
      } else {
        console.log("ok     " + name + "  sha256=" + digest);
      }
      continue;
    }

    if (current !== upstream) fs.writeFileSync(destination, upstream);
    console.log("wrote  " + name + "  sha256=" + digest);
  }

  if (check) {
    if (drifted) {
      console.log("\n" + drifted + " 个文件与上游不一致；运行 node tools/sync-upstream.cjs");
      process.exit(1);
    }
    console.log("\n全部与上游 v7.15.0 一致");
  }
}

main().catch(function (error) {
  console.error(error.message);
  process.exit(1);
});
