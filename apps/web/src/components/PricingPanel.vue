<script setup lang="ts">
import { reactive, ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { pricingDefaults, targetPrice, checkPricing } from '../../../../packages/core/pricing.mjs';
import type { Draft } from '../types';
const props = defineProps<{ draft: Draft }>();
const config = reactive<Record<string, number | null>>({
  ...pricingDefaults,
  ...props.draft.pricingConfig,
});
watch(
  config,
  () => {
    props.draft.pricingConfig = { ...config };
  },
  { deep: true },
);
const error = ref('');
const rows = ref<any[]>([]);
const fields: [string, string][] = [
  ['exchange', '1 CNY = RUB（示例 11，请核对）'],
  ['margin', '目标经营利润率 %'],
  ['shipping', '每件国际运费 CNY'],
  ['domestic', '国内运输分摊 CNY'],
  ['packaging', '包装成本 CNY'],
  ['commissionLow', '≤1500 RUB 佣金 %'],
  ['commissionMid', '1500–5000 RUB 佣金 %'],
  ['commissionHigh', '>5000 RUB 佣金 %'],
  ['logisticsRate', '物流平台服务费 %'],
  ['logisticsMinRub', '服务费下限 RUB'],
  ['logisticsMaxRub', '服务费上限 RUB'],
  ['contractRate', '运输合同服务费 %'],
  ['acquiringRate', '银行收单 %'],
  ['exchangeRate', '汇兑提现准备 %'],
  ['advertisingRate', '广告预算 %'],
  ['lossRate', '售后净损失准备 %'],
  ['otherRate', '其他比例服务费 %'],
  ['importTax', '卖家承担进口税额 CNY'],
  ['chinaTax', '中国固定税额 CNY'],
  ['taxRate', '按收入核定税费 %'],
  ['labor', '每件人工 CNY'],
  ['fixed', '固定费用分摊 CNY'],
  ['other', '其他单件支出 CNY'],
];
async function apply() {
  error.value = checkPricing(config);
  if (error.value) return;
  if (props.draft.variants.some((v) => Number(v.price) > 0)) {
    try {
      await ElMessageBox.confirm(
        '重新计算将替换当前所有规格售价，手动修改的售价也会替换。',
        '重新定价',
        { confirmButtonText: '重新计算', cancelButtonText: '取消' },
      );
    } catch {
      return;
    }
  }
  try {
    const cache = new Map();
    const results = props.draft.variants.map((v) => {
      if (!cache.has(v.cost)) cache.set(v.cost, targetPrice(v.cost, config, props.draft.currency));
      return { sku: v.sku, ...cache.get(v.cost) };
    });
    results.forEach((r, i) => (props.draft.variants[i].price = r.price));
    props.draft.pricingConfig = { ...config };
    rows.value = results;
    ElMessage.success('已按每个规格采购价填入售价，请保存草稿');
  } catch (e) {
    error.value = (e as Error).message;
  }
}
</script>
<template>
  <section class="panel mt" style="padding: 20px">
    <h3>Ozon 定价工作台 · 逐规格算价</h3>
    <p class="muted">
      按同事定价器已核对的费用规则计算：逐项人民币四舍五入到分，佣金按卢布售价分档，物流服务费保底封顶，再反算目标利润。当前采用无活动折扣、无平台补偿、预算费用模式。
    </p>
    <p class="muted">
      国际运费填写当前报价，佣金填写本商品实际类目费率。示例汇率和其他费率需要核对；税额未填与确认 0
      元不同。完整历史物流模板、活动折扣和账单实扣尚未接入。
    </p>
    <a href="https://pricing-workbench.xian.chatgpt.site/" target="_blank" rel="noreferrer"
      >打开同事的完整定价器 ↗</a
    >
    <el-collapse class="mt"
      ><el-collapse-item title="定价参数（首次使用请补齐）" name="parameters">
        <el-form label-position="top"
          ><div class="form-grid three">
            <el-form-item v-for="[key, label] in fields" :key="key" :label="label">
              <el-input-number
                v-model="config[key]"
                :min="0"
                :precision="key === 'exchange' ? 4 : 2"
                :controls="false"
                style="width: 100%"
              />
            </el-form-item></div
        ></el-form> </el-collapse-item
    ></el-collapse>
    <el-alert v-if="error" :title="error" type="warning" :closable="false" class="mt" />
    <el-button type="primary" class="mt" @click="apply">按各规格采购价自动填写售价</el-button>
    <p v-if="rows.length" class="muted">
      已计算 {{ rows.length }} 个规格，售价 {{ Math.min(...rows.map((r) => r.price)) }}–{{
        Math.max(...rows.map((r) => r.price))
      }}
      {{ draft.currency }}。修改采购价、包装或费用后，请重新计算。
    </p>
  </section>
</template>
