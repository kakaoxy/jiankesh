import { expect, test } from "@playwright/test";

import { loginAsAdmin, resetBankDemo } from "./helpers";

/**
 * 回归：字段数组级校验错误必须可见。
 * zodResolver + useFieldArray 会把 `rate_tiers` 的 issue 挂在 `rate_tiers.root`，
 * 只读 `rate_tiers.message` 会静默拦截发布（用户看不到任何提示）。
 * 演示库复位仅在 BANK_E2E_RESET=1 时执行 beforeAll/afterAll，默认保留手工数据；
 * 本 spec 依赖 /banks/2 与中信银行演示政策存在，复位后即为固定基线。
 */
test.beforeAll(resetBankDemo);
test.afterAll(resetBankDemo);

test("档位金额倒序时给出可见提示且不发布", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/banks/2");
  await page.getByRole("button", { name: "更新政策" }).first().click();

  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("heading", { name: "更新银行政策" })).toBeVisible();

  // 归一到“刚开启档位”的状态：若当前已开启则先关，再开启（只保留 1 个空档位）。
  const toggle = drawer.getByRole("switch");
  if ((await toggle.getAttribute("aria-checked")) === "true") await toggle.click();
  await toggle.click();
  await drawer.getByRole("button", { name: "添加档位" }).click();
  await expect(drawer.getByRole("button", { name: /^删除档位/ })).toHaveCount(2);

  // 两档都填返点，确保唯一错误是金额顺序。
  await drawer.locator("#tier-pub-0").fill("5");
  await drawer.locator("#tier-pub-1").fill("6");
  await drawer.locator("#tier-min-0").fill("200");
  await drawer.locator("#tier-min-1").fill("100");

  await drawer.getByRole("button", { name: "发布更新" }).click();
  await expect(drawer.getByText("档位金额需从低到高严格递增")).toBeVisible();
  // 校验失败不发布：抽屉保持打开，且没有成功 toast。
  await expect(drawer.getByRole("heading", { name: "更新银行政策" })).toBeVisible();
  await expect(page.getByText(/政策 V\d+ 已发布/)).toHaveCount(0);

  // 某档三项返点全空时，字段级提示同样可见。
  for (const id of ["tier-pub-1", "tier-pri-1", "tier-sub-1"]) {
    await drawer.locator(`#${id}`).fill("");
  }
  await drawer.locator("#tier-min-0").fill("0");
  await drawer.locator("#tier-min-1").fill("100");
  await drawer.getByRole("button", { name: "发布更新" }).click();
  await expect(drawer.getByText("每档至少填一项返点")).toBeVisible();
  await expect(drawer.getByText("档位金额需从低到高严格递增")).toBeHidden();

  // 关闭抽屉，避免留下脏表单状态。
  await page.reload();
});

test("开启按揭金额分档并发布后名册显示档位摘要", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/banks/2");
  await page.getByRole("button", { name: "更新政策" }).first().click();

  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("heading", { name: "更新银行政策" })).toBeVisible();

  const toggle = drawer.getByRole("switch");
  if ((await toggle.getAttribute("aria-checked")) === "true") await toggle.click();
  await toggle.click();
  await drawer.getByRole("button", { name: "添加档位" }).click();

  await drawer.locator("#tier-min-0").fill("0");
  await drawer.locator("#tier-pub-0").fill("5");
  await drawer.locator("#tier-pri-0").fill("6");
  await drawer.locator("#tier-sub-0").fill("1");
  await drawer.locator("#tier-min-1").fill("100");
  await drawer.locator("#tier-pub-1").fill("6");
  await drawer.locator("#tier-pri-1").fill("7");
  await drawer.locator("#tier-sub-1").fill("1");

  await drawer.getByRole("button", { name: "发布更新" }).click();
  await expect(page.getByText(/政策 V\d+ 已发布/)).toBeVisible({ timeout: 15_000 });

  await page.goto("/banks");
  const row = page.getByRole("table", { name: "机构名册" }).getByRole("row").filter({ hasText: "中信银行" });
  await expect(row).toContainText("分 2 档");
});
