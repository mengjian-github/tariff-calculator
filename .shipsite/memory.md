# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
- 2026-12-26 · The Tariff Calculator's contact form fits its white panel at 320px with equal side margins, and its CSV export keeps the existing column order with a final insurance_usd column whose freight_usd excludes insurance. — owner's words: "对齐联系表单并修正导出运费保险分列" — examples, not rules: /contact/ 320 下 x24 宽298 的输入和消息框越出白色面板，右边被裁; 保留现有 CSV 列序，最后增加 insurance_usd — why: The contact inputs were clipped at phone width and the exported freight_usd wrongly bundled insurance into its value. (from owner)
- 2026-12-23 · 只在这一次部署中同意替换卡片所指的线上版本，上线结果以「进度」为准。 — owner's words: "已同意替换卡片所指的线上版本。这个选择只适用于该次部署，上线结果请看「进度」。" — why: 这是针对该次部署的一次性替换决定，并非需要长期保留的站点规范。 (from owner)
- 2026-12-22 · On tariff-calculator.net, update only the duty estimate, HTS lookup and CSV counting/download, computing totals and unit prices from an itemized breakdown with per-line tax rates, and keep login, payment, plans, data, pr — owner's words: "仅更新 tariff-calculator.net 的关税估算、HTS 查询及 CSV 计量和下载。保留现有登录、支付、套餐、数据、价格、域名和自动质检发布流程。按统一美分明细计算总额和单价，逐项设置税率，零手续费不回退。" — examples, not rules: 保留现有登录、支付、套餐、数据、价格、域名和自动质检发布流程; 零手续费不回退 — why: The operator wants a scoped change that leaves the existing business and release machinery untouched. (from owner)
- 2026-12-22 · CSV exports are counted against the visitor's plan and original monthly quota, retries de-duplicate, and no cargo information is sent. — owner's words: "CSV 按套餐和原月额度计数，导出重试去重，不传货物信息。" — why: The operator set these constraints for how CSV counting and download behave on this site. (from owner)
- 2026-12-22 · The duty calculator is completed with per-line scoring, dual suppliers and export-retry protection, and the HTS code lookup is connected to the estimate. — owner's words: "关税计算器沿原项补齐逐项取分、双供应商及导出重试保护，税号查询与估算联通。" — why: The operator wants these three capabilities added on this site as part of the same change. (from owner)
- 2026-12-22 · This round fixes only the reproduced wrong calculation, the estimate with no terminal state, the failed HTS lookup and the same-source CSV export on Tariff Calculator, keeping existing features, login, plan prices and en — owner's words: "本次只修 Tariff Calculator 已复现的错算、估算无终态、HTS 查询失败和同源导出，以及影响这些操作的界面。基于 ver_e31335b1-850 继续，保留原有功能、登录、套餐价格及权益、支付配置、数据、域名、事件和自动质检发布策略。" — examples, not rules: 保留原有功能、登录、套餐价格及权益、支付配置、数据、域名、事件和自动质检发布策略; 保留当前销售开关和登录配置，不提前开启销售 — why: The operator scoped the run to the four reproduced defects and explicitly protected the surrounding product and release setup. (from owner)
- 2026-12-22 · CSV export stays behind the site's real paid entitlement, deducted server-side per month against the existing Pro 50 / Business 200 quotas without storing goods, amounts or files, while the estimate itself runs free loca — owner's words: "本次只修 Tariff Calculator 已复现的错算、估算无终态、HTS 查询失败和同源导出，以及影响这些操作的界面。基于 ver_e31335b1-850 继续，保留原有功能、登录、套餐价格及权益、支付配置、数据、域名、事件和自动质检发布策略。先读 components/native/DutyTool.tsx、HtsTool.tsx、HtsPage.tsx、HomePage.tsx、lib/ui-strings.ts、lib/capabilities.ts、hts-rates 结构和 backend/routes.mjs。遵守平台文件边界，不删工具或弱化质检。直接实现并跑实际正反例。 1. /：当前错误合同把附加率乘在基础税上并漏了货值，不能再将该返回值直接当落地总额。保留 data-capability=”duty-estimate” data-jtbd-action=”esti" — examples, not rules: 免费工具本地免登录; Pro 50 / Business 200; 不把付费入口设为免费工具主按钮 — why: The operator wants the promised CSV export wired to the real paid identity while the free tool keeps working locally for anonymous visitors. [seen 2×] (from owner)

## Never do
_(none yet)_

## Product decisions
_(none yet)_

## Open issues
- 2026-12-21 · 本阶段渲染不可用（owner_browser_unavailable:cloud_browser_held，站长未开云端浏览器），首页首屏草稿已写入并两次被挡，未得到渲染图。 — why: 站长本月不加云端浏览器开销，站点自身运行器也无法提供浏览器；提示明确要求继续 check_design 与 look_at_reference。 (from run_6c6dd289-bcc-design)

## Lessons
_(none yet)_
