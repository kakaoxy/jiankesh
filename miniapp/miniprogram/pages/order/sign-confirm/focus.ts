/** 422 字段错误定位与提交后返回详情页。 */
import { SIGN_FIELD_IDS } from "./types";

export function focusSignError(errors: Record<string, string>): void {
  const first = Object.keys(SIGN_FIELD_IDS).find((key) => errors[key]);
  if (!first) {
    return;
  }
  const id = SIGN_FIELD_IDS[first];
  setTimeout(() => {
    const query = wx.createSelectorQuery();
    query.select(`#${id}`).boundingClientRect();
    query.selectViewport().scrollOffset();
    query.exec((res: WechatMiniprogram.IAnyObject[]) => {
      const rect = res[0] as { top?: number } | null;
      const scroll = res[1] as { scrollTop?: number } | null;
      if (!rect || !scroll || typeof rect.top !== "number") {
        return;
      }
      wx.pageScrollTo({
        scrollTop: Math.max(0, (scroll.scrollTop || 0) + rect.top - 80),
        duration: 200,
      });
    });
  }, 60);
}

export function leaveToOrderDetail(orderId: number): void {
  const pages = getCurrentPages();
  const previous = pages.length > 1 ? pages[pages.length - 2] : null;
  if (previous && previous.route && previous.route.indexOf("pages/order/detail") >= 0) {
    wx.navigateBack();
    return;
  }
  wx.redirectTo({ url: `/pages/order/detail/index?id=${orderId}&mode=ops` });
}
