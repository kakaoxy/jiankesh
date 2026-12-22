import {
  clearLoginSession,
  ensureSession,
  homePath,
  login,
  resolveDefaultWorkbench,
} from "../../utils/auth";
import { errorMessage, isApiError, request } from "../../utils/request";
import { takeLoginNotice } from "../../utils/session";

interface FieldErrors {
  account?: string;
  password?: string;
}

Page({
  data: {
    account: "",
    password: "",
    showPassword: false,
    submitting: false,
    errors: {} as FieldErrors,
    mustChangePassword: false,
    cpCurrent: "",
    cpNew: "",
    cpConfirm: "",
    cpErrors: {} as Record<string, string>,
    cpSubmitting: false,
    loginNotice: "",
  },

  onLoad() {
    const notice = takeLoginNotice();
    if (notice) {
      this.setData({ loginNotice: notice });
      return;
    }
    ensureSession()
      .then((user) => {
        if (wx.getStorageSync("must_change_password")) {
          this.setData({ mustChangePassword: true });
          return;
        }
        wx.reLaunch({ url: homePath(resolveDefaultWorkbench(user)) });
      })
      .catch(() => {
        const latestNotice = takeLoginNotice();
        if (latestNotice) {
          this.setData({ loginNotice: latestNotice });
        }
      });
  },

  onAccountInput(event: WechatMiniprogram.Input) {
    this.setData({ account: event.detail.value, "errors.account": "" });
  },

  onPasswordInput(event: WechatMiniprogram.Input) {
    this.setData({ password: event.detail.value, "errors.password": "" });
  },

  onTogglePassword() {
    this.setData({ showPassword: !this.data.showPassword });
  },

  async onSubmit() {
    if (this.data.submitting) {
      return;
    }
    const account = this.data.account.trim();
    const password = this.data.password;
    const errors: FieldErrors = {};
    if (!account) {
      errors.account = "请输入账号";
    }
    if (!password) {
      errors.password = "请输入密码";
    }
    if (Object.keys(errors).length > 0) {
      this.setData({ errors });
      return;
    }
    this.setData({ submitting: true, errors: {} });
    try {
      const response = await login(account, password);
      if (response.must_change_password) {
        this.setData({ mustChangePassword: true });
        return;
      }
      wx.reLaunch({ url: homePath(resolveDefaultWorkbench(response.user)) });
    } catch (error) {
      if (isApiError(error) && Object.keys(error.fieldErrors).length > 0) {
        this.setData({
          errors: {
            account: error.fieldErrors.account || "",
            password: error.fieldErrors.password || "",
          },
        });
      }
      wx.showToast({ title: errorMessage(error), icon: "none" });
    } finally {
      this.setData({ submitting: false });
    }
  },

  onCpInput(event: WechatMiniprogram.Input) {
    const field = event.currentTarget.dataset.field as string;
    if (!field) {
      return;
    }
    this.setData({ [field]: event.detail.value, [`cpErrors.${field}`]: "" });
  },

  async onSubmitChangePassword() {
    if (this.data.cpSubmitting) {
      return;
    }
    const errors: Record<string, string> = {};
    if (!this.data.cpCurrent) {
      errors.cpCurrent = "请输入当前密码";
    }
    if (!this.data.cpNew) {
      errors.cpNew = "请输入新密码";
    }
    if (this.data.cpNew !== this.data.cpConfirm) {
      errors.cpConfirm = "两次输入的新密码不一致";
    }
    if (Object.keys(errors).length > 0) {
      this.setData({ cpErrors: errors });
      return;
    }
    this.setData({ cpSubmitting: true, cpErrors: {} });
    try {
      await request("/auth/change-password", {
        method: "POST",
        data: { current_password: this.data.cpCurrent, new_password: this.data.cpNew },
      });
      this.setData({ mustChangePassword: false });
      wx.showToast({ title: "密码已修改，请重新登录", icon: "none" });
      clearLoginSession();
    } catch (error) {
      wx.showToast({ title: errorMessage(error), icon: "none" });
    } finally {
      this.setData({ cpSubmitting: false });
    }
  },

  onCloseChangePassword() {
    // 未改密前只允许此操作，不允许关闭后继续使用。
    wx.showToast({ title: "请先修改密码", icon: "none" });
  },

});
