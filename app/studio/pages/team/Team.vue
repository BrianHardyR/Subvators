<script setup lang="ts">
// Team: you, the people you work with, and how Studio is set up. Each section opens its own page.
// Only the sections the person's scopes cover are listed (Members, Privacy notice and Your data are for
// admins; Enumerators needs the enumerators scope; Web settings needs website and Enquiries needs enquiries).
import { computed } from "vue";
import ListRow from "@/studio/components/ListRow.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import SectionList from "@/studio/components/SectionList.vue";
import { usePage } from "@/studio/page.js";
import { useCan, useMe } from "@/studio/session.js";
import { keys, useApi } from "@/lib/query.js";
import { plural, roleName } from "@/lib/format.js";
import { retentionWords } from "@shared/privacy-notice.js";
import type { MembersReply } from "@shared/api/team-members.js";
import type { FieldTeam, PrivacyReply } from "@shared/api/team.js";
import type { EnquiriesList } from "@shared/api/enquiries.js";

usePage({ title: "Team" });
const me = useMe();
const can = useCan();
const admin = computed(() => can("team"));
const field = computed(() => can("enumerators"));
const web = computed(() => can("website"));
const enq = computed(() => can("enquiries"));
const members = useApi<MembersReply>(keys.team, "/api/team", { enabled: admin });
const roster = useApi<FieldTeam>(keys.roster, "/api/enumerators", { enabled: field });
const privacy = useApi<PrivacyReply>(keys.privacy, "/api/team/privacy", { enabled: admin });
const enquiries = useApi<EnquiriesList>([...keys.enquiries, "list", ""], "/api/enquiries", { enabled: enq });
const enquiryLine = computed(() => {
  const d = enquiries.data.value;
  if (!d) return "Messages from the website's contact form";
  return d.counts.new ? `${plural(d.counts.new, "new enquiry", "new enquiries")} · ${d.counts.all.toLocaleString()} in all` : `${plural(d.counts.all, "enquiry", "enquiries")} · none new`;
});

const memberLine = computed(() => {
  const list = members.data.value?.members.filter((m) => !m.breakglass && !m.disabled);
  return list ? `${plural(list.length, "person signs", "people sign")} in to Studio` : "People who sign in to Studio";
});
const rosterLine = computed(() => {
  const d = roster.data.value;
  if (!d) return "Your field team";
  const active = d.people.filter((p) => p.active).length;
  return `${plural(active, "person", "people")} in the field team`;
});
const privacyLine = computed(() => {
  const p = privacy.data.value?.privacy;
  if (!p) return "Shown at the start of every form";
  if (!p.controller) return "Not set up yet: forms show no notice";
  return `Set up · answers kept ${p.retentionMonths ? retentionWords(p.retentionMonths, "en") : "until deleted"}`;
});
</script>

<template>
  <PageIntro title="Team" lead="You, the people you work with, and how Studio is set up." />
  <SectionList>
    <ListRow title="You" icon="person" :sub="me.data.value ? `${me.data.value.name} · ${roleName(me.data.value.role)}` : ''" :to="{ name: 'you' }" />
  </SectionList>
  <SectionList v-if="admin || field" heading="People">
    <ListRow v-if="admin" title="Members" icon="team" :sub="memberLine" :to="{ name: 'members' }" />
    <ListRow v-if="field" title="Enumerators" icon="phone" :sub="rosterLine" :to="{ name: 'enumerators' }" />
  </SectionList>
  <SectionList v-if="web || enq" heading="Website">
    <ListRow v-if="web" title="Web settings" icon="globe" sub="Buttons, contact email, links and the contact form" :to="{ name: 'web-settings' }" />
    <ListRow v-if="enq" title="Enquiries" icon="mail" :sub="enquiryLine" :to="{ name: 'enquiries' }" />
  </SectionList>
  <SectionList heading="Setup">
    <ListRow v-if="admin" title="Privacy notice" icon="shield" :sub="privacyLine" :to="{ name: 'privacy' }" />
    <ListRow title="Connections" icon="plug" sub="Database, AI help and search" :to="{ name: 'connections' }" />
    <ListRow v-if="admin" title="Your data" icon="database" sub="What is stored, and a backup to download" :to="{ name: 'data' }" />
  </SectionList>
  <SectionList heading="Support">
    <ListRow title="Help" icon="help" sub="Every how-to guide in one place, and the tours to replay" :to="{ name: 'help' }" />
  </SectionList>
</template>
