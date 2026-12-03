# G1 ACQ · 土区 30TB（单条映射）

只有一条规则：

```
g1.ios.30tb.ai.pro.m  ->  com.google.one.30tb.m
```

没有管理页、不读本机配置、不写存储、不采集、不改其它编号。对应上游
[crhywun/g1-acq](https://gitlab.com/crhywun/g1-acq) `v7.15.0` 的「土区 30TB」模板。

## 安装

```text
https://gh-proxy.com/https://raw.githubusercontent.com/guyue211/g1-sku-live/main/g1-acq-tr30tb/g1-acq-tr-30tb.plugin
```

直连备用：

```text
https://raw.githubusercontent.com/guyue211/g1-sku-live/main/g1-acq-tr30tb/g1-acq-tr-30tb.plugin
```

Loon → 配置 → 插件 → 添加 → 从 URL 添加。装完确认 HTTPS 解密已开、`one.google.com`
在主机名列表里（插件会并入），然后断开重连一次。

## 只留这一个

**把其它 G1 改写插件全关掉**，包括：

- `g1-acq-v715/`（十套模板 + 管理页）
- `g1-acq/` 下那五个 v7.12 单模板插件

Loon 对同一次响应只跑一条 Response 脚本，按配置顺序取第一条命中。开着两个不是叠加，是
其中一个彻底失效而你不知道是哪个。这个插件不读本机配置，跟管理页那套没有共享状态。

## 用

1. 保持 Loon 连接，进 Google App → Google One 方案页；
2. 脚本日志里应该出现 `[g1-acq:tr-30tb] hits=1  g1.ios.30tb.ai.pro.m -> com.google.one.30tb.m`；
3. 进订阅流程，看 App Store 面板给的金额与周期。

`hits=0` 说明这次响应里没有这个编号——大概率是源升版了，去管理页那套插件的「原始 SKU 清单」
看实际下发的是什么。

## 金额

`com.google.one.30tb.m` 是 Google One 的 30TB 编号。上游文档里 2949.99 里拉是**旧**
`g1.ios.30tb.m` 的历史报价记录，不是这个编号的实机价格。实际金额、周期、能不能出单，
看本次 App Store 收银台。

## 测试

```sh
cd g1-acq-tr30tb && node test/run.cjs
```

```
11 passed, 0 failed
```

覆盖：单处/多处替换、标点邻接、其它 30TB 编号不动、超集编号 `…pro.m2` 不误伤、前缀粘字母
不命中、非 `/ai?` 与非 `one.google.com` 放行、非文本响应、脚本不碰存储、插件只挂一条脚本。

同 `g1-acq-v715` 一样：这只证明脚本逻辑对，不证明真机。装上一次、看一眼日志就知道。
