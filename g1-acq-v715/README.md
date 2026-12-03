# G1 ACQ · Loon 移植（上游 v7.15.0）

把 [crhywun/g1-acq](https://gitlab.com/crhywun/g1-acq) 的 Shadowrocket 模块原样搬到 Loon。
上游是「替换商品编号」的工具：手机收到 Google One 方案页响应后，脚本按你保存的规则把原始
SKU 换成目标 SKU 再交给 App 加载。价格、周期、权益仍由 App Store 与 Google One 返回。

响应改写、原始 SKU 采集、本机管理页、五套模板、JSON 导出全部保留，**脚本正文与上游
`v7.15.0` 逐字节一致**，一个字符没改。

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

## 五套模板

| 模板 | 匹配 | 原始 → 目标 |
|---|---|---|
| 1 元 Pro · 月付源核对 | 两条精确 | `g1.ios.2tb.ai.m` → `com.google.gemini.2tb.ai.m.3month_ip_99p`<br>`g1.ios.ai.2tb.m.ip_3mo_75p.acq` → 同上 |
| 土区 20TB | 精确 | `g1.ios.20tb.m.v2` → `g1.ios.20tb.m` |
| 土区 30TB | 精确 | `g1.ios.30tb.ai.pro.m` → `com.google.one.30tb.m` |
| Ultra 20TB/30TB 三个月 75p | 两条精确 | `g1.ios.20tb.m.v2` → `g1.20tb.3months_ip_75p.acq`<br>`g1.ios.30tb.ai.pro.m` → `g1.ai.ultra.3months_ip_75p.acq` |
| Pro 12 个月 90p | 前缀 | `g1.ios.2tb.` → `g1.2tb.ai.12months_ip_90p` |

- 精确匹配优先于前缀匹配。应用「1 元 Pro」不会覆盖 2TB 前缀 90p 规则，两条可以同时用。
- 土区模板与 Ultra 75p 共用同一个 20TB / 30TB 源，同一源以最后应用的目标为准。
- 1 元 Pro 的源是旧 Pro 月付编号与一条已采集的 AI 月付候选；候选的套餐归属仍待实机核对。
- 土区金额（1989.99 / 2949.99 里拉）是公开报价记录，不是本次购买价格。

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

## 插件内部会不会打架

一个插件里挂两条脚本，只有管理页那个 URL 是两条脚本都「看得见」的，两边都做了排除：

| 脚本 | 阶段 | 匹配 | 碰到管理页 URL 时 |
|---|---|---|---|
| `g1-acq.js` | http-response | `^https:\/\/one\.google\.com\/` | 第一段就 `$done({})` 返回，不碰响应、不写记录 |
| `g1-sku-report.js` | http-request | `…/g1-sku-report\/?(?:\?|$)` | 只有它应答，请求不出设备 |

而且 Loon 的规则是**一次请求最多跑一条 Request 脚本、一次响应最多跑一条 Response 脚本**，
请求阶段已经被报告脚本应答掉的请求，响应阶段根本不会再有脚本执行。两道保险。

其余 URL 上两者互不相干：报告脚本只认管理页路径，改写脚本只认 `/ai?` 才真正动手。

## 真正的冲突在哪

不在插件内部，在**装了几个插件**。

Loon 对同一次响应只跑一条 Response 脚本，按配置顺序取第一条命中。所以同时开两个 G1 改写插件，
不是「叠加改写」，是**其中一个完全失效**，而你不知道失效的是哪个。更麻烦的是 `g1-acq/` 下那五个
v7.12 插件把映射写死在脚本里、根本不读本机配置——万一它们抢到执行权，你在管理页点「应用模板」
等于白点。

**只留一个 G1 改写入口。** 装了 `g1-acq-v715` 就把 `g1-acq/` 那五个全关掉。

模板之间则是上游设计好的互斥，不是 bug：

| 情况 | 结果 |
|---|---|
| 精确规则 vs 前缀规则，同一编号 | 精确胜。所以「1 元 Pro」和「12 个月 90p」能同时开 |
| 两个模板共用同一个源（20TB / 30TB） | 后应用的覆盖先应用的，同一源永远只有一条启用规则 |
| 同一模板连点两次 | 原位更新，不产生重复规则 |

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
跑 23 项断言：默认三条映射、精确优先于前缀、非 `/ai?` 与非文本放行、采集落库、管理页 HTML 与
JSON 导出、五套模板应用后的实际改写结果、过期 revision 409、缺 Origin 403、插件与脚本一致性、
两个脚本生成块逐字节相同。

```
23 passed, 0 failed
```

**这只证明脚本逻辑在 Loon 的 API 形状下正确，不证明真机上一定能跑。** 见下一节。

## 没验到的部分

我在本机没有 Loon 运行环境，以下环节没有实机验证过，按顺序排查：

1. **插件能否被 Loon 解析**——语法按官方文档写的（`http-response <re> script-path=..., requires-body=true`），但没在 Loon 里加载过；
2. **管理页能否在 Safari 打开**——依赖 http-request 阶段用 `$done({response})` 本地应答，Loon 文档确认支持该形式；
3. **Loon 是否给 http-request 脚本传 `$request.body` 与 `Origin` 头**——保存/应用模板要靠这两个，缺任一个会返回 400/403；
4. **大响应会不会被截断**——`/ai?` 响应较大，Loon 对 `requires-body` 的正文大小上限没有公开数值；
5. **目标编号收银台认不认**——脚本只换编号，能不能出单是 App Store 的事。

第 1、2 条一装就知道：插件装上后 Safari 打开管理页，看到 **本机脚本已接管 · v7.15.0** 就说明前两条过了。
第 3 条点一次「应用模板」，页面回「模板已保存到本机」就说明过了。

## 与上游的差异

无。`g1-acq.js` 与 `g1-sku-report.js` 是上游 `v7.15.0` 的原件，逐字节相同：

```
40c544554a23450ffad863a3ae418f8edbffb9522cf52d25f5cf63e6e0e8157d  g1-acq.js
fe4536e8e1fc5cc277bb11fccb0f6cec88c64bfe85bf048a2de13ca295cd7d82  g1-sku-report.js
```

上游更新后重新同步、改插件里的 `?v=` 串：

```sh
node tools/sync-upstream.cjs           # 拉 v7.15.0 并写回
node tools/sync-upstream.cjs --check   # 校验本地是否与上游一致
```

换版本改 `tools/sync-upstream.cjs` 顶部的 `UPSTREAM` 常量。

上游 `v7.15.0` 与 `main` HEAD `3a5b3a0` 内容一致。
