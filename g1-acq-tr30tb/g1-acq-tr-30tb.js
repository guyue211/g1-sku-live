/* G1 ACQ Loon Script: 土区 30TB（单条精确映射）
 * 上游: crhywun/g1-acq v7.15.0 模板 tr-ultra-30tb
 *
 *   exact g1.ios.30tb.ai.pro.m  ->  com.google.one.30tb.m
 *
 * 只做这一件事：不读本机配置、不写存储、不采集、不改其它编号。
 */
"use strict";

(function () {
  var TAG = "g1-acq:tr-30tb";
  var FROM = "g1.ios.30tb.ai.pro.m";
  var TO = "com.google.one.30tb.m";

  var url = typeof $request === "object" && $request ? $request.url : "";
  if (typeof url !== "string" || !/^https:\/\/one\.google\.com\/ai\?/.test(url)) {
    $done({});
    return;
  }

  var body = typeof $response === "object" && $response ? $response.body : undefined;
  if (typeof body !== "string" || !body) {
    $done({});
    return;
  }

  // 整 token 匹配：前面不能是 . _ @ % - 或字母数字，后面不能是 . _ - 或字母数字。
  // 这样 g1.ios.30tb.ai.pro.m2 之类的变体不会被误伤。
  var hits = 0;
  var out = body.replace(
    /(^|[^A-Za-z0-9._@%-])g1\.ios\.30tb\.ai\.pro\.m(?=$|[^A-Za-z0-9._-])/g,
    function (match, before) {
      hits += 1;
      return before + TO;
    }
  );

  console.log("[" + TAG + "] hits=" + hits + (hits ? "  " + FROM + " -> " + TO : ""));
  $done(hits ? { body: out } : {});
})();
