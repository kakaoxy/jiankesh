// T# 演示选项：后端订单 API 未实现，机构/门店/经纪人/信贷员均为本地假数据。
import type { ApprovalCondition, LoanMethod, SalesPolicy, Supervision, WorkType } from "./types";

export type OrganizationOfficer = {
  id: string;
  name: string;
  title: string;
  phone: string;
};

export type Organization = {
  id: string;
  shortName: string;
  branch: string;
  fullName: string;
  address: string;
  monthCount: number;
  settleAmount: string;
  cycle: string;
  policy: string;
  mark: string;
  officers: OrganizationOfficer[];
};

export const ORGANIZATIONS: Organization[] = [
  {
    id: "citic-jingan",
    shortName: "中信",
    branch: "静安",
    fullName: "中信银行股份有限公司上海静安支行",
    address: "静安区南京西路 1266 号",
    monthCount: 12,
    settleAmount: "86.4 万",
    cycle: "27 天",
    policy: "0.12%",
    mark: "中信",
    officers: [
      { id: "wang-min", name: "王敏", title: "对公客户经理", phone: "021-6288 9901" },
      { id: "sun-li", name: "孙立", title: "零售信贷经理", phone: "021-6288 9907" },
    ],
  },
  {
    id: "cmb-shanghai",
    shortName: "招商",
    branch: "上海分行营业部",
    fullName: "招商银行股份有限公司上海分行营业部",
    address: "浦东新区陆家嘴环路 1000 号",
    monthCount: 9,
    settleAmount: "72.0 万",
    cycle: "25 天",
    policy: "0.12%",
    mark: "招商",
    officers: [
      { id: "li-zhen", name: "李振", title: "零售信贷经理", phone: "021-5876 2210" },
      { id: "he-jing", name: "何婧", title: "对公客户经理", phone: "021-5876 2233" },
    ],
  },
  {
    id: "boc-pudong",
    shortName: "中国银行",
    branch: "浦东分行",
    fullName: "中国银行股份有限公司上海市浦东分行",
    address: "浦东新区张杨路 838 号",
    monthCount: 7,
    settleAmount: "58.6 万",
    cycle: "31 天",
    policy: "0.10%",
    mark: "中行",
    officers: [
      { id: "zhou-ning", name: "周宁", title: "个人金融经理", phone: "021-5032 1188" },
      { id: "gao-yuan", name: "高远", title: "信贷经理", phone: "021-5032 1190" },
    ],
  },
  {
    id: "ccb-xuhui",
    shortName: "建设",
    branch: "徐汇",
    fullName: "中国建设银行股份有限公司上海徐汇支行",
    address: "徐汇区肇嘉浜路 1065 号",
    monthCount: 6,
    settleAmount: "41.2 万",
    cycle: "29 天",
    policy: "0.12%",
    mark: "建行",
    officers: [
      { id: "chen-hao", name: "陈昊", title: "房贷客户经理", phone: "021-6418 7720" },
      { id: "lu-xian", name: "陆娴", title: "零售信贷经理", phone: "021-6418 7731" },
    ],
  },
];

export const SALES_POLICIES: SalesPolicy[] = ["标准 0.12%", "专项 0.15%", "一单一议"];

export const OWNERS = ["顾清和", "唐思远", "陈知行"];

export const RECEIVERS = ["不指定", "沈嘉禾", "周*婷", "顾*文", "许*宁"];

export const SALES_PEOPLE = ["沈嘉禾", "周*婷", "顾*文", "许*宁"];

export const STORES = [
  { name: "陆家嘴门店", district: "浦东新区" },
  { name: "静安寺门店", district: "静安区" },
  { name: "大宁门店", district: "静安区" },
];

export const AGENTS: Record<string, { name: string; phone: string }[]> = {
  陆家嘴门店: [
    { name: "王*敏", phone: "021-6288 3300" },
    { name: "李*婷", phone: "021-6288 3312" },
  ],
  静安寺门店: [{ name: "张*凯", phone: "021-6255 1180" }],
  大宁门店: [{ name: "陈*雯", phone: "021-6655 2201" }],
};

export const INTENT_BANKS = ["招商", "中国", "中信", "建设", "暂不确定"];

export const LOAN_METHODS: LoanMethod[] = ["组合贷", "商贷", "公积金"];

export const APPROVAL_CONDITIONS: ApprovalCondition[] = ["收件收据放款", "新产证放款"];

export const SUPERVISIONS: Supervision[] = ["暂不确定", "不监管", "纯监管", "带押过户"];

export const AGENCIES = ["置业担保", "同策"];

export const WORK_TYPES: WorkType[] = ["上班族", "企业主", "灵活就业", "其他"];

export const SIGN_TIMES = ["10:00", "10:30", "14:30", "16:00"];
