<script setup lang="ts">
defineProps<{
  label: string
  modelValue: string
  items: { label: string; value: string; icon?: string; color?: string }[]
}>()
defineEmits<{ 'update:modelValue': [value: string] }>()
const group = useId()
</script>

<template>
  <fieldset class="choice-group">
    <legend>{{ label }}</legend>
    <div class="choices" :class="{ triple: items.length === 3 }">
      <label v-for="item in items" :key="item.value">
        <input type="radio" :name="group" :value="item.value" :checked="modelValue === item.value"
          @change="$emit('update:modelValue', item.value)">
        <span>
          <UIcon v-if="item.icon" :name="item.icon" />
          <i v-if="item.color" :style="{ background: item.color }" />
          <bdi>{{ item.label }}</bdi>
        </span>
      </label>
    </div>
  </fieldset>
</template>

<style scoped>
.choice-group { min-width:0; padding:0; margin:0; width:100% }
legend { font-weight:600; font-size:.94rem; margin-bottom:10px }
.choices { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px }
.triple { grid-template-columns:repeat(3,minmax(0,1fr)) }
label { display:flex; align-items:center; gap:9px; padding:12px; min-height:50px; border-radius:13px;
  cursor:pointer; background:var(--tp-bg); border:1px solid var(--tp-border); transition:background .2s,border-color .2s }
label:hover { border-color:color-mix(in srgb,var(--tp-accent) 55%,var(--tp-border)) }
label:has(:checked) { color:var(--tp-accent); border-color:var(--tp-accent);
  background:linear-gradient(130deg,color-mix(in srgb,var(--tp-accent) 15%,transparent),color-mix(in srgb,var(--tp-accent) 4%,transparent)) }
label:has(:focus-visible) { outline:2px solid var(--tp-accent); outline-offset:2px }
input { appearance:none; flex:none; width:17px; height:17px; border-radius:50%; border:1.5px solid var(--ui-text-muted); cursor:pointer }
input:checked { border-color:var(--tp-accent); background:var(--tp-accent); box-shadow:inset 0 0 0 3px var(--tp-panel) }
label>span { display:flex; align-items:center; gap:8px; font-size:.89rem; font-weight:500; overflow-wrap:anywhere }
span>span { font-size:20px; flex:none }
i { width:15px; height:15px; border-radius:5px; flex:none }
.triple label { position:relative; justify-content:center }
.triple input { position:absolute; inset-inline-start:9px; top:10px; width:14px; height:14px }
.triple label>span { flex-direction:column; gap:5px }
@media(max-width:480px){
  label { padding:10px 8px; gap:6px }
  label>span { font-size:.82rem; gap:6px }
  .triple label { padding-top:18px }
}
</style>
