/** 题目里有没有值得整理成逐行推导的计算信号；纯法律 / 历史问题常被模型误标成 solve。 */
const COMPUTATION_OPERATOR = /[=+×÷*/^√∑∫<>≤≥≈]|\\(?:frac|sqrt)/;
const COMPUTATION_WORD = /(?:求|计算|证明|推导|多少|几(?:个|位|种|次|年|天|小时|分钟|秒|米|克|千克|元|%)|方程|函数|几何|面积|体积|概率|速度|加速度|位移|浓度|电压|电阻|功率)/;

export function looksLikeComputation(question: string): boolean {
  return COMPUTATION_OPERATOR.test(question) || COMPUTATION_WORD.test(question);
}
