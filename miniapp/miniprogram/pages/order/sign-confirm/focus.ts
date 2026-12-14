/** 422 字段错误定位。 */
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
