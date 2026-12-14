<script setup lang="ts">
// One row: an icon, its name, one line of status, and a chevron. Opens `to`, or runs the click when there is no `to`.
// The icon is decorative (the name is what screen readers say); `tone` tints its tile: forest for something live,
// gold for something to look at, warn for something late. `dot` marks something nobody has looked at yet
// (an unread enquiry); its text is what screen readers say.
import { RouterLink, type RouteLocationRaw } from "vue-router";
import Icon, { type IconName } from "./Icon.vue";
defineProps<{
  title: string; sub?: string; icon: IconName; tone?: "forest" | "gold" | "warn";
  to?: RouteLocationRaw; tag?: string; tagOff?: boolean; href?: string; dot?: string;
}>();
defineEmits<{ click: [] }>();
</script>

<template>
  <li>
    <component
      :is="to ? RouterLink : href ? 'a' : 'button'" class="lrow"
      v-bind="to ? { to } : href ? { href } : { type: 'button' }"
      @click="!to && !href && $emit('click')"
    >
      <span class="ic" :class="tone"><Icon :name="icon" /></span>
      <b><span v-if="dot" class="dot" role="img" :aria-label="dot" />{{ title }}</b><small v-if="sub">{{ sub }}</small>
      <span v-if="tag" class="tag" :class="{ off: tagOff }">{{ tag }}</span><Icon v-else name="chevron" />
    </component>
  </li>
</template>
