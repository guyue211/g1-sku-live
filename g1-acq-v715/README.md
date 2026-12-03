# G1 ACQ · Loon 移植（上游 v7.15.0）

把 [crhywun/g1-acq](https://gitlab.com/crhywun/g1-acq) 的 Shadowrocket 模块原样搬到 Loon。
上游是「替换商品编号」的工具：手机收到 Google One 方案页响应后，脚本按你保存的规则把原始
SKU 换成目标 SKU 再交给 App 加载。价格、周期、权益仍由 App Store 与 Google One 返回。

这一版不是简化版——响应改写、原始 SKU 采集、本机管理页、五套模板、JSON 导出全部保留，
脚本正文与上游 `v7.15.0` 逐字节一致（SHA-256 见文末）。

## 安装

Loon → 配置 → 插件 → 添加 → 从 URL 添加，粘贴：

```text
https://gh-proxy.com/https://raw.githubusercontent.com/guyue211/g1-sku-live/main/g1-acq-v715/g1-acq.plugin
```

GitHub 直连（国内常超时，作备用）：

```text
https://raw.githubusercontent.com/guyue211/g1-sku-live/main/g1-acq-v715/g1-acq.plugin
```

装完确认三件事：

1. **HTTPS 解密已开**，`one.google.com` 在主机名列表里（插件会自动并入）；
2. **只留一个 G1 改写入口**——已经装了 `g1-acq/` 下那五个 v7.12 单模板插件的，全部关掉；
3. 断开再连一次 Loon，让插件与解密配置生效。

## 用法

1. 保持 Loon 连接，Safari 打开 <https://one.google.com/g1-sku-report>；
2. 页面顶部出现 **本机脚本已接管 · v7.15.0** 即接管成功；
3. 在「预制映射模板」点需要的卡片 → **应用模板**；
4. 退出并重新进入 Google App 的方案页（已打开的页面要重进，缓存里的响应不会重新走脚本）；
5. 回管理页刷新，看卡片的命中次数与每个源 SKU 的实际目标。

首次安装、没有自定义配置时，跑的是内置三条：2TB 前缀 → `g1.2tb.ai.12months_ip_90p`、
20TB → `g1.20tb.3months_ip_75p.acq`、30TB → `g1.ai.ultra.3months_ip_75p.acq`。

## 模板

| 模板 | 匹配 | 原始 → 目标 |
|---|---|---|
| 1 元 Pro · 月付源核对 | 两条精确 | `g1.ios.2tb.ai.m` → `com.google.gemini.2tb.ai.m.3month_ip_99p`<br>`g1.ios.ai.2tb.m.ip_3mo_75p.acq` → 同上 |
| 土区 20TB | 精确 | `g1.ios.20tb.m.v2` → `g1.ios.20tb.m` |
| 土区 30TB | 精确 | `g1.ios.30tb.ai.pro.m` → `com.google.one.30tb.m` |
| Ultra 20TB/30TB 三个月 75p | 两条精确 | `g1.ios.20tb.m.v2` → `g1.20tb.3months_ip_75p.acq`<br>`g1.ios.30tb.ai.pro.m` → `g1.ai.ultra.3months_ip_75p.acq` |
| Pro 12 个月 90p | 前缀 | `g1.ios.2tb.` → `g1.2tb.ai.12months_ip_90p` |
| **30TB · Chrome 商品** | 精确 | `g1.ios.20tb.m.v2` → `com.google.chrome.ios.30tb.m` |
| **30TB · Google App 商品** | 精确 | `g1.ios.20tb.m.v2` → `com.google.GoogleMobile.30tb.m` |
| **30TB · Gmail 商品** | 精确 | `g1.ios.20tb.m.v2` → `com.google.Gmail.30tb.m` |
| **30TB · Maps 商品** | 精确 | `g1.ios.20tb.m.v2` → `com.google.Maps.30tb.m` |
| **30TB · Calendar 商品** | 精确 | `g1.ios.20tb.m.v2` → `com.google.calendar.30tb.m` |

最后五条是本地新增（上游没有）。五条共用同一个源 `g1.ios.20tb.m.v2`，所以**互斥**：
在管理页点哪一张，这个源就指向哪一张的目标，后点的覆盖先点的；它们与土区 20TB、Ultra 75p
也共用该源，同样以最后应用的为准。目标编号是各 App 自己的 30TB 商品，买的时候从哪个 App
进方案页就用哪个——Chrome 的商品编号带 `.ios.` 中缀，其余四个不带，照抄即可，别手改。

- 精确匹配优先于前缀匹配。应用「1 元 Pro」不会覆盖 2TB 前缀 90p 规则，两条可以同时用。
- 1 元 Pro 的源是旧 Pro 月付编号与一条已采集的 AI 月付候选；候选的套餐归属仍待实机核对。
- 土区金额（1989.99 / 2949.99 里拉）是公开报价记录，不是本次购买价格。
- 分应用五条里只有 Chrome 的编号形态经过上游 `loon-tr-30tb-mock` 那套本地映射验证过；
  其余四个按 `com.google.<App>.30tb.m` 的命名推的，收银台认不认要实机点一次才知道。

## 与小火箭模块的差异

| | 小火箭 `.sgmodule` | 本插件 `.plugin` |
|---|---|---|
| 脚本行 | `type=http-response,pattern=<re>,\nrequires-body=1,max-size=0` | `http-response <re> ... requires-body=true` |
| 正文大小 | `max-size=0`（不限） | Loon 无此参数，`requires-body=true` 全量读取 |
| 超时 | 无 | `timeout=60`（大响应别用默认值） |
| MitM 合并 | `hostname = %APPEND% one.google.com` | 插件 `[MITM]` 自动并入，无需 `%APPEND%` |
| 脚本 API | `$request`/`$response`/`$persistentStore`/`$done` | 同名同签名，正文无需改动 |

本地应答走 `$done({response:{status,headers,body}})`，这是 Loon 官方 http-request 的返回形式，
上游脚本本来就这么写，所以管理页、303 回跳、409/403 全部原样可用。

## 排错

| 现象 | 查什么 |
|---|---|
| 管理页打不开 / 白屏 | HTTPS 解密没开，或 `one.google.com` 不在主机名列表 |
| 页面显示「等待当前配置的新响应记录」 | 方案页是进之前就打开过的，退出重进 |
| 命中 0 次 | 原始 SKU 清单里看实际下发的编号，与模板的源对不上就是源升版了 |
| 点了应用没变化 | 模板只写配置，下一次响应才生效；重进方案页 |
| 购买面板报错 | 与本插件无关的收银台行为；确认 MITM 里没加 `apple.com` / `icloud.com` |

## 测试

```sh
cd g1-acq-v715 && node test/loon-sim.cjs
```

`test/loon-sim.cjs` 用 `vm` 起一个 Loon 形状的运行时（`$request`/`$response`/`$persistentStore`/`$done`），
跑 30 项断言：默认三条映射、精确优先于前缀、非 `/ai?` 与非文本放行、采集落库、管理页 HTML 与
JSON 导出、十套模板应用后的实际改写结果、同源覆盖行为、过期 revision 409、缺 Origin 403、
插件与脚本一致性、两个脚本生成块逐字节相同。

```
30 passed, 0 failed
```

## 与上游的差异

脚本正文是上游 `v7.15.0` 加一处本地补丁，补丁只落在两个脚本里逐字节相同的
`mapping-config` 生成块内，三处：

1. `validSku` / `validPrefix` 的命名空间白名单加 `chrome`、`GoogleMobile`、`Gmail`、`Maps`、`calendar`；
2. `presets()` 末尾追加五条 30TB 分应用模板；
3. 校验失败提示改成 `目标需为 g1. 或 com.google.* 编号。`。

生成块以外一行没动。重新拉取上游并打补丁：

```sh
node tools/sync-upstream.cjs           # 拉 v7.15.0 + 打补丁 + 写回
node tools/sync-upstream.cjs --check   # 校验当前文件是否等于「上游 + 补丁」
```

换上游版本时改 `tools/sync-upstream.cjs` 顶部的 `UPSTREAM` 常量，重跑，再改插件里的 `?v=` 串。

## 上游指纹

```
40c544554a23450ffad863a3ae418f8edbffb9522cf52d25f5cf63e6e0e8157d  v7.15.0 原始 g1-acq.js
fe4536e8e1fc5cc277bb11fccb0f6cec88c64bfe85bf048a2de13ca295cd7d82  v7.15.0 原始 g1-sku-report.js
80237541612fa4483b1ae6934f525cfd2b341d808c582fbf87eb2d8998b11155  本地 g1-acq.js（打补丁后）
e13560059876ef35072b68bc73010992b026ed58f47406b7cd2106488c1ceb54  本地 g1-sku-report.js（打补丁后）
```

上游 <https://gitlab.com/crhywun/g1-acq> 的 `v7.15.0` 与 `main` HEAD `3a5b3a0` 内容一致。
