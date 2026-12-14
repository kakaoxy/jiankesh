Component({
  options: {
    multipleSlots: true,
  },
  properties: {
    show: {
      type: Boolean,
      value: false,
    },
    title: {
      type: String,
      value: "",
    },
    subtitle: {
      type: String,
      value: "",
    },
    closeable: {
      type: Boolean,
      value: true,
    },
    maxHeight: {
      type: String,
      value: "88vh",
    },
  },
  methods: {
    onClose() {
      this.triggerEvent("close");
    },
    noop() {
      /* 阻止冒泡 */
    },
  },
});
