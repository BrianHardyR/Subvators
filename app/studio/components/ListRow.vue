<script setup lang="ts">
// One row: its name, one line of status, and a chevron. Opens `to`, or runs the click when there is no `to`.
import { RouterLink, type RouteLocationRaw } from "vue-router";
import Icon from "./Icon.vue";
defineProps<{ title: string; sub?: string; to?: RouteLocationRaw; tag?: string; tagOff?: boolean; href?: string }>();
defineEmits<{ click: [] }>();
</script>

<template>
  <li>
    <RouterLink v-if="to" class="lrow" :to="to">
      <b>{{ title }}</b><small v-if="sub">{{ sub }}</small>
      <span v-if="tag" class="tag" :class="{ off: tagOff }">{{ tag }}</span><Icon v-else name="chevron" />
    </RouterLink>
    <a v-else-if="href" class="lrow" :href="href">
      <b>{{ title }}</b><small v-if="sub">{{ sub }}</small>
      <span v-if="tag" class="tag" :class="{ off: tagOff }">{{ tag }}</span><Icon v-else name="chevron" />
    </a>
    <button v-else class="lrow" type="button" @click="$emit('click')">
      <b>{{ title }}</b><small v-if="sub">{{ sub }}</small>
      <span v-if="tag" class="tag" :class="{ off: tagOff }">{{ tag }}</span><Icon v-else name="chevron" />
    </button>
  </li>
</template>
