interface PickerOption {
  id: number;
  name: string;
  sub?: string;
  short?: string;
}

Component({
  properties: {
    show: {
      type: Boolean,
      value: false,
    },
    title: {
      type: String,
      value: "请选择",
    },
    searchPlaceholder: {
      type: String,
      value: "搜索",
    },
    searchable: {
      type: Boolean,
      value: true,
    },
    options: {
      type: Array,
      value: [] as PickerOption[],
    },
    selectedId: {
      type: Number,
      value: 0,
    },
    quickCreateText: {
      type: String,
      value: "",
    },
    emptyText: {
      type: String,
      value: "没有可选的",
    },
    keywordMaxLength: {
      type: Number,
      value: 64,
    },
  },
  data: {
    keyword: "",
    filtered: [] as PickerOption[],
    activeId: 0,
  },
  observers: {
    show(value: boolean) {
      if (value) {
        this.setData({
          keyword: "",
          filtered: this.data.options,
          activeId: this.data.selectedId,
        });
      }
    },
    options(value: PickerOption[]) {
      this.applyFilter(this.data.keyword, value);
    },
    selectedId(value: number) {
      this.setData({ activeId: value });
    },
  },
  methods: {
    applyFilter(keyword: string, source?: PickerOption[]) {
      const options = source ?? this.data.options;
      const text = keyword.trim();
      const filtered = text
        ? options.filter(
            (item) =>
              item.name.indexOf(text) >= 0 || (item.sub ? item.sub.indexOf(text) >= 0 : false),
          )
        : options;
      this.setData({ filtered });
    },
    onSearchInput(event: WechatMiniprogram.Input) {
      const keyword = event.detail.value;
      this.setData({ keyword });
      this.applyFilter(keyword);
    },
    onClearSearch() {
      this.setData({ keyword: "" });
      this.applyFilter("");
    },
    onOptionTap(event: WechatMiniprogram.TouchEvent) {
      const { id } = event.currentTarget.dataset as { id?: number };
      const item = this.data.options.find((option) => option.id === id);
      if (!item) {
        return;
      }
      this.setData({ activeId: item.id });
      this.triggerEvent("select", { id: item.id, name: item.name, item });
    },
    onQuickCreate() {
      this.triggerEvent("quickcreate");
    },
    onClose() {
      this.triggerEvent("close");
    },
  },
});
