// Studio's pages: one address per page, as laid out in docs/STUDIO_DESIGN.md.
import { createRouter, createWebHistory, type RouteRecordRaw } from "vue-router";

export type Tab = "home" | "forms" | "insights" | "team";
declare module "vue-router" {
  interface RouteMeta {
    /** The tab bar entry the page belongs to. */
    tab?: Tab;
    /** Only admins can open it. */
    admin?: boolean;
    /** Opens without signing in (sign-in itself). */
    open?: boolean;
  }
}

const page = (tab: Tab, extra: Partial<RouteRecordRaw["meta"]> = {}) => ({ tab, ...extra });

const routes: RouteRecordRaw[] = [
  { path: "/sign-in", name: "sign-in", component: () => import("./pages/SignIn.vue"), meta: { open: true } },
  { path: "/new-password", name: "new-password", component: () => import("./pages/NewPassword.vue"), meta: { open: true } },

  { path: "/", name: "home", component: () => import("./pages/home/Home.vue"), meta: page("home") },

  { path: "/forms", name: "forms", component: () => import("./pages/forms/Forms.vue"), meta: page("forms") },
  { path: "/forms/new", name: "form-new", component: () => import("./pages/editor/NewForm.vue"), meta: page("forms") },
  { path: "/forms/:form", name: "form", component: () => import("./pages/forms/Form.vue"), meta: page("forms") },
  { path: "/forms/:form/edit", name: "form-edit", component: () => import("./pages/editor/Editor.vue"), meta: page("forms") },
  { path: "/forms/:form/publishing", name: "form-publishing", component: () => import("./pages/forms/Publishing.vue"), meta: page("forms") },
  { path: "/forms/:form/links", name: "form-links", component: () => import("./pages/forms/Links.vue"), meta: page("forms") },
  { path: "/forms/:form/links/new", name: "form-link-new", component: () => import("./pages/forms/NewLink.vue"), meta: page("forms") },
  { path: "/forms/:form/links/:link", name: "form-link", component: () => import("./pages/forms/Link.vue"), meta: page("forms") },
  { path: "/forms/:form/enumerators", name: "form-enumerators", component: () => import("./pages/forms/FormEnumerators.vue"), meta: page("forms") },
  { path: "/forms/:form/enumerators/assign", name: "form-assign", component: () => import("./pages/forms/Assign.vue"), meta: page("forms") },
  { path: "/forms/:form/test", name: "form-test", component: () => import("./pages/forms/TestAnswers.vue"), meta: page("forms") },

  { path: "/insights", name: "insights", component: () => import("./pages/home/InsightsList.vue"), meta: page("insights") },
  // One dashboard per form; its sections share the filters, the version and the test-answers switch.
  {
    path: "/insights/:form", component: () => import("./pages/insights/Dashboard.vue"), meta: page("insights"),
    children: [
      { path: "", name: "insights-form", component: () => import("./pages/insights/Progress.vue"), meta: page("insights") },
      { path: "collection", name: "insights-collection", component: () => import("./pages/insights/Collection.vue"), meta: page("insights") },
      { path: "questions", name: "insights-questions", component: () => import("./pages/insights/Questions.vue"), meta: page("insights") },
      { path: "analysis", name: "insights-analysis", component: () => import("./pages/insights/Analysis.vue"), meta: page("insights") },
      { path: "download", name: "insights-download", component: () => import("./pages/insights/Download.vue"), meta: page("insights") },
    ],
  },

  { path: "/team", name: "team", component: () => import("./pages/team/Team.vue"), meta: page("team") },
  { path: "/team/you", name: "you", component: () => import("./pages/team/You.vue"), meta: page("team") },
  { path: "/team/members", name: "members", component: () => import("./pages/team/Members.vue"), meta: page("team", { admin: true }) },
  { path: "/team/members/new", name: "member-new", component: () => import("./pages/team/NewMember.vue"), meta: page("team", { admin: true }) },
  { path: "/team/members/:email", name: "member", component: () => import("./pages/team/Member.vue"), meta: page("team", { admin: true }) },
  { path: "/team/enumerators", name: "enumerators", component: () => import("./pages/team/Enumerators.vue"), meta: page("team") },
  { path: "/team/enumerators/new", name: "enumerator-new", component: () => import("./pages/team/NewEnumerator.vue"), meta: page("team") },
  { path: "/team/enumerators/:id", name: "enumerator", component: () => import("./pages/team/Enumerator.vue"), meta: page("team") },
  { path: "/team/privacy", name: "privacy", component: () => import("./pages/team/Privacy.vue"), meta: page("team", { admin: true }) },
  { path: "/team/connections", name: "connections", component: () => import("./pages/team/Connections.vue"), meta: page("team") },
  { path: "/team/data", name: "data", component: () => import("./pages/team/YourData.vue"), meta: page("team", { admin: true }) },
  { path: "/team/help", name: "help", component: () => import("./pages/team/Help.vue"), meta: page("team") },
  { path: "/team/help/:guide", name: "guide", component: () => import("./pages/team/GuidePage.vue"), meta: page("team") },

  { path: "/:rest(.*)*", redirect: { name: "home" } },
];

export const router = createRouter({
  history: createWebHistory("/studio/"),
  routes,
  scrollBehavior: (_to, _from, saved) => saved ?? { top: 0 },
});
