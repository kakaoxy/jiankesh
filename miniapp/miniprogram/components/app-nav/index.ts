/** Tab 页自定义导航：左侧品牌图 + 居中标题（032 §4.3；系统胶囊保留）。 */
Component({
  properties: {
    title: {
      type: String,
      value: "",
    },
  },
  data: {
    statusBarHeight: 24,
  },
  lifetimes: {
    attached() {
      let height = 24;
      try {
        const info = wx.getWindowInfo();
        height = info.statusBarHeight || 24;
      } catch {
        const info = wx.getSystemInfoSync();
        height = info.statusBarHeight || 24;
      }
      this.setData({ statusBarHeight: height });
    },
  },
});
