# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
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
