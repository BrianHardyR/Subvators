<script setup lang="ts">
// One row: its name, one line of status, and a chevron. Opens `to`, or runs the click when there is no `to`.
// `dot` marks something nobody has looked at yet (an unread enquiry); its text is what screen readers say.
import { RouterLink, type RouteLocationRaw } from "vue-router";
import Icon from "./Icon.vue";
defineProps<{ title: string; sub?: string; to?: RouteLocationRaw; tag?: string; tagOff?: boolean; href?: string; dot?: string }>();
defineEmits<{ click: [] }>();
</script>

<template>
  <li>
    <RouterLink v-if="to" class="lrow" :to="to">
      <b><span v-if="dot" class="dot" role="img" :aria-label="dot" />{{ title }}</b><small v-if="sub">{{ sub }}</small>
      <span v-if="tag" class="tag" :class="{ off: tagOff }">{{ tag }}</span><Icon v-else name="chevron" />
    </RouterLink>
    <a v-else-if="href" class="lrow" :href="href">
      <b><span v-if="dot" class="dot" role="img" :aria-label="dot" />{{ title }}</b><small v-if="sub">{{ sub }}</small>
      <span v-if="tag" class="tag" :class="{ off: tagOff }">{{ tag }}</span><Icon v-else name="chevron" />
    </a>
    <button v-else class="lrow" type="button" @click="$emit('click')">
      <b><span v-if="dot" class="dot" role="img" :aria-label="dot" />{{ title }}</b><small v-if="sub">{{ sub }}</small>
      <span v-if="tag" class="tag" :class="{ off: tagOff }">{{ tag }}</span><Icon v-else name="chevron" />
    </button>
  </li>
</template>
