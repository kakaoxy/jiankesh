import { upperAmount, wanToYuan } from "./amount.ts";
import type { DocBlock, DocResult, DocSegment, PaymentForm } from "./types";

type AmountKey = "deposit" | "downPayment" | "downPaymentTotal" | "secondPayment" | "tailAmount";

const T = (t: string): DocSegment => ({ t, m: false });
const H = (t: string): DocSegment => ({ t, m: true });

/**
 * 付款协议文书：模板 A（上家有抵押）/ 模板 B（上家无抵押）。
 * 条款正文、编号与高亮片段逐字移植自设计稿 Main.dc.html buildPaymentDoc（含 F1 旧文案）。
 */
export function buildPaymentDoc(f: PaymentForm): DocResult {
  const blocks: DocBlock[] = [];
  const add = (...segs: DocSegment[]) => blocks.push({ cls: "doc-p", segs });
  const addH = (...segs: DocSegment[]) => blocks.push({ cls: "doc-h", segs });
  const small = (k: AmountKey) => String(Number(wanToYuan(f[k])));
  const big = (k: AmountKey) => upperAmount(wanToYuan(f[k]));
  const hasTail = f.hasTail === true;
  const retained = hasTail && f.tailRetained === true;
  const loan = f.buyerLoan === true;
  let custodianText = "乙方";
  if (retained && f.custodian === "agency") custodianText = "居间方（" + String(f.custodianCompany).trim() + "）";

  add(T("根据本合同第十二条的规定，经甲乙双方协商，就付款相关事宜达成如下一致 ："));

  addH(T("1、关于首期房价款的支付："));
  add(T("1.1 乙方已于签订本合同前向甲方支付定金计人民币"), H(small("deposit")), T("元整【大写："), H(big("deposit")), T("】，待本合同签订后，该定金自动转为部分首期房价款；"));
  add(T("1.2 乙方应于"), H(String(f.downPaymentTime).trim()), T("，向甲方支付首期房价款计人民币"), H(small("downPayment")), T("元整【大写："), H(big("downPayment")), T("】。"));
  if (retained) {
    add(T("1.3 甲方同意乙方从本条 1.2 款所述房款中先行扣留尾款计人民币"), H(small("tailAmount")), T("元整【大写："), H(big("tailAmount")), T("】，由"), H(custodianText), T("保管，待尾款支付条件成就后，依据相关约定再行支付甲方。"));
  }
  add(T("如此，共同构成全额首期房价款计人民币"), H(small("downPaymentTotal")), T("元整【大写："), H(big("downPaymentTotal")), T("】。"));

  if (f.mortgage === true) {
    addH(T("2、关于甲方的还款以及抵押注销的办理："));
    add(T("2.1 预约还款：待甲乙双方签订合同后二个工作日内，甲方应向抵押权人预约还款，并确认抵押权人许可的最早的具体还款日期；"));
    add(T("2.2 专款专用：甲方承诺，甲方所收到的首期房价款将于抵押权人许可的最早还款日专项用于且仅用于全额还清其尚欠抵押权人的借款余额。（不足部分由甲方自行补足）否则，甲方自收到该款项之日起向乙方承担违约责任。"));
    add(T("2.3 抵押注销材料的取得：待甲方还清全部欠款后，应于抵押权人许可的最短时限内，从抵押权人处取得该不动产之他项权证、注销抵押申请书、还款凭证等相关材料之原件并办理抵押注销手续。"));
  }

  const n = f.mortgage === true ? 3 : 2;
  addH(T(n + "、关于第二期房价款的支付："));
  if (loan) {
    add(T(n + ".1 甲方同意乙方通过向贷款银行申请人民币"), H(small("secondPayment")), T("元整【大写："), H(big("secondPayment")), T("】贷款的形式支付第二期房价款；"));
    add(T(n + ".2 贷款申请：乙方应于签订本合同后七日内向贷款银行等申请贷款，签订相关合同或协议，办理一切相关手续。甲方应积极配合乙方办理贷款申请手续并及时提供所需材料。"));
    add(T(n + ".3 贷款支付：乙方应于该不动产所在区不动产登记事务中心办理完成以乙方为所有权人的不动产权证和以贷款银行为抵押权人的他项权证后三个工作日之内自行或委托他人领取上述权证原件，并于一个工作日内提供给贷款银行配合放款。第二期房价款由贷款银行代为支付，放款期限以贷款银行为准，甲乙双方应积极配合及时向贷款银行提供所需材料。"));
    add(T(n + ".4 贷款差额的补足：若乙方之贷款申请未经审核通过或未全额审核通过，乙方应于办理产权过户手续当日内将第二期房价款全额或差额补足并支付甲方。"));
  } else {
    add(T("乙方应于"), H(String(f.secondPaymentTime).trim()), T("向甲方支付第二期房价款计人民币"), H(small("secondPayment")), T("元整【大写："), H(big("secondPayment")), T("】。"));
  }

  const m = n + 1;
  addH(T(m + "、关于产权过户等交易手续的办理："));
  if (loan) {
    add(T(m + ".1 过户："), H("待乙方之贷款申请经贷款银行审核通过后七个工作日内，且"), T("最晚不得超过本合同正文第六条约定日期，甲乙双方应赴该不动产所在区不动产登记事务中心申请办理产权过户及抵押登记手续（若有），并取得收件收据等相关文件；"));
  } else {
    add(T(m + ".1 过户：最晚不得超过本合同正文第六条约定日期，甲乙双方应赴该不动产所在区不动产登记事务中心申请办理产权过户及抵押登记手续（若有），并取得收件收据等相关文件；"));
  }
  add(T(m + ".2 缴税：待可缴税之日起五个工作日内，甲乙双方需共同（或委托某方或第三方）前往该区不动产登记事务中心缴纳本次交易过程中应缴的税和费，并取得完税证明及相关发票原件。（实际缴税方应于缴税后五个工作日内将对应的票据相应联交付票据所示的纳税人）"));
  add(T(m + ".3 领证：待可领取新的不动产权证及他项权利证明（若有）之日起三个工作日内，乙方应自行或委托他人及时领取权证文件。"));

  const k = m + 1;
  addH(T(k + "、关于不动产的交接："));
  if (hasTail) {
    add(H(String(f.handoverTimeWithTail).trim()), T("，甲乙双方应对该不动产进行验看、清点，甲方应将该不动产交付乙方。"));
  } else {
    add(H(String(f.handoverTimeNoTail).trim()), T("，甲乙双方应按照本合同或另行达成的约定对该不动产进行验看、清点，甲方应将该不动产交付乙方。待水电及物业费等费用结清（若有），租赁主体变更手续完成（若有）且甲方已将该不动产名下的户口全部迁出（若有）后，甲乙双方应签署《房屋交接书》予以确认。"));
  }

  let last = k;
  if (hasTail) {
    last = k + 1;
    addH(T(last + "、关于尾款的支付："));
    add(T("双方确认，房价尾款的支付条件为：甲、乙双方按照本合同或另行达成的约定已完成不动产交接手续、租赁主体变更手续（若有）且甲方已将该不动产名下的户口全部迁出（若有），并签署《房屋交接书》确认无误后，由"), H(custodianText), T("向甲方支付尾款计人民币"), H(small("tailAmount")), T("元整【大写："), H(big("tailAmount")), T("】。"));
  }
  last += 1;
  add(T(last + "、若甲、乙双方按照本附件（即付款协议）履行与正文条款约定不一致，双方同意按照本附件（即付款协议）约定履行。"));
  return { blocks, count: last };
}
