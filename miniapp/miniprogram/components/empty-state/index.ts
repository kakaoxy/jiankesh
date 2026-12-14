Component({
  properties: {
    title: {
      type: String,
      value: "",
    },
    desc: {
      type: String,
      value: "",
    },
    actionText: {
      type: String,
      value: "",
    },
    icon: {
      type: String,
      value: "单",
    },
  },
  methods: {
    onAction() {
      this.triggerEvent("action");
    },
  },
});
